// Review items: one per book line (or per description update / check-up finding).
// Ids are derived from durable evidence (supplier + order number + ISBN), never from sheet row
// numbers or file ids, so re-uploads, screenshots of the same order, and sorted/edited sheets
// all land on the same item.
import { receivedQuantity } from "./extract/lines.mjs";
import { normalizeIsbn } from "./isbn.mjs";
import { SITE_GENRES } from "./metadata/index.mjs";
import { FORMAT_LABELS } from "./site/catalog.mjs";
import { centsToDollars, fingerprint, parseMoneyToCents, parseQuantity, stableId, titleKey, toPlainText } from "./text.mjs";
import { normalizeFormat } from "./extract/lines.mjs";
import { isThinSynopsis } from "./describe.mjs";

export const STATUS = {
  NEW: "New upload",
  PROCESSING: "Processing",
  NEEDS: "Needs information",
  READY: "Ready for review",
  APPROVED: "Approved",
  PUBLISHED: "Published",
  FAILED: "Couldn't process",
  SKIPPED: "Skipped",
  NOCHANGE: "No change needed",
};

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Was this order already counted before the agent took over? Every past order's copies are in the
 * catalog, so adding one of them again would count the same books twice.
 *   "counted"  a listed past order        "held"     a listed order that needs a person's answer first
 *   "old"      dated on or before the last full count      "undated"  no date, so we can't tell
 */
export function orderHistory(doc, stock = {}) {
  const has = (list) => Boolean(doc.orderNumber) && (list || []).some((n) => norm(n) === norm(doc.orderNumber));
  if (has(stock.countedOrders)) return "counted";
  if (has(stock.heldOrders)) return "held";
  if (!stock.countedThrough) return null;
  const at = Date.parse(doc.orderDate || "");
  if (Number.isNaN(at)) return "undated";
  return new Date(at).toISOString().slice(0, 10) <= stock.countedThrough ? "old" : null;
}

/** Durable key for one order line. */
export function lineKey(doc, line, file, occurrence) {
  const what = line.isbn13 || `${titleKey(line.title)}|${line.format || ""}`;
  // Supplier names vary between a PDF, a screenshot and a spreadsheet of one order, or are missing. A long
  // order number is enough by itself. A short one ("1001") could be two suppliers', so the supplier is added.
  const number = norm(doc.orderNumber);
  if (number) return stableId("line", number.length >= 6 ? "" : norm(doc.supplier).slice(0, 6), number, what, occurrence);
  return stableId("line", file.contentHash, what, occurrence);
}

/**
 * Turns one file's extraction into item updates. Returns { created[], updated[], corrections[], ignored }.
 * `items` is the Map of all known items (mutated).
 */
export function mergeExtraction({ items, file, extraction, mode, stock }) {
  const { document, lines } = extraction;
  const out = { created: [], updated: [], corrections: [], ignored: 0, nonBook: 0 };
  const seenInDoc = new Map();
  for (const line of lines) {
    if (!line.isBook) { out.nonBook++; continue; }
    const doc = { ...document, orderNumber: line.orderNumber || document.orderNumber, orderDate: line.orderDate || document.orderDate, supplier: line.supplier || document.supplier };
    const what = `${norm(doc.orderNumber)}|${line.isbn13 || titleKey(line.title)}`;
    const occurrence = seenInDoc.get(what) || 0;
    seenInDoc.set(what, occurrence + 1);
    const key = lineKey(doc, line, file, occurrence);
    const source = { fileId: file.id, fileName: file.name, link: file.link || null, ref: line.sourceRef, uploadedAt: file.modifiedTime || null };
    const order = { supplier: doc.supplier || null, hasOrderNumber: Boolean(doc.orderNumber), orderDate: doc.orderDate || null, documentType: doc.documentType, history: orderHistory(doc, stock) };
    const kind = mode === "reconcile" ? "reconcile" : "order-line";
    const id = stableId(kind === "reconcile" ? "chk" : "item", key);
    const existing = items.get(id);

    if (!existing) {
      const item = newItem({ id, kind, lineKeys: [key], line, order, sources: [source] });
      if (occurrence > 0) item.flags.push("This book appears more than once on the same order — check it isn't a duplicate row.");
      // The same delivery can arrive as an order and an invoice with different numbers. Nothing proves it, so say so.
      const qty = receivedQuantity(line);
      const similar = kind === "order-line" && line.isbn13 && qty > 0 && [...items.values()].find((i) => i.kind === "order-line" && i.line?.isbn13 === line.isbn13 && receivedQuantity(i.line) === qty && i.sources[0]?.fileId !== file.id);
      if (similar) item.flags.push(`"${similar.sources[0].fileName}" has the same book and the same number of copies. If it's the same delivery, choose Skip.`);
      items.set(id, item);
      out.created.push(item);
      continue;
    }
    if (!existing.sources.some((s) => s.fileId === file.id)) existing.sources.push(source);
    const qtyChanged = receivedQuantity(existing.line) !== receivedQuantity(line) || existing.line.lineStatus !== line.lineStatus;
    if (!qtyChanged) { out.ignored++; continue; } // same line seen again (duplicate upload / overlapping screenshot)
    if (existing.merged) {
      // A corrected document changes a line that's already live: propose the difference.
      const delta = (receivedQuantity(line) ?? 0) - (receivedQuantity(existing.line) ?? 0);
      const cid = stableId("fix", key, receivedQuantity(line), line.lineStatus);
      if (!items.has(cid) && delta !== 0) {
        const fix = newItem({ id: cid, kind: "correction", lineKeys: [key], line, order, sources: [source] });
        fix.correctionOf = existing.id;
        fix.correctionDelta = delta;
        fix.flags.push(`A newer upload of this order changes the count by ${delta > 0 ? "+" : ""}${delta}. Approve to adjust the site.`);
        items.set(cid, fix);
        out.corrections.push(fix);
      }
    } else {
      existing.line = line;
      existing.order = order;
      existing.history.push({ at: new Date().toISOString(), note: "Updated from a newer upload of this order." });
      existing.edits.copies = undefined; // re-ask: quantity evidence changed
      out.updated.push(existing);
    }
  }
  return out;
}

export function newItem({ id, kind, lineKeys = [], line = null, order = null, sources = [], bookId = null }) {
  return {
    id, kind, lineKeys, line, order, sources, bookId,
    createdAt: new Date().toISOString(),
    match: null, metadata: null, cover: null, description: null,
    enrich: { attempts: 0, pending: true, lastError: null },
    edits: {}, decision: "", flags: [], history: [],
    proposal: null, missing: [], status: STATUS.PROCESSING,
    approvedFingerprint: null, applied: null, merged: null, published: null,
  };
}

// The shop only lists books with a checked cover (tests/catalog.test.ts).
const NO_COVER = "A cover picture. We couldn't find a good one, so Noah needs to add it.";
const WEIGHT_NOTE = "Once it's live, add its weight on the store's Weights page so it can be shipped.";
const usableCover = (item) => ["ok", "low-res"].includes(item.cover?.status);

/** Description-update item for a published book whose description is thin. */
export function descriptionItem(book) {
  const item = newItem({ id: stableId("desc", book.id), kind: "description", bookId: book.id });
  item.line = { title: book.title, author: book.author, isbn13: book.isbn || null, format: book.formats?.[0]?.id || null };
  return item;
}

export { isThinSynopsis };

/** Reads Mandy's edits from the sheet row (only the editable columns). */
export function applyEdits(item, row) {
  if (!row) return;
  const e = {};
  if (row.copies !== undefined && String(row.copies).trim() !== "") e.copies = parseQuantity(row.copies) ?? "invalid";
  if (row.price !== undefined && String(row.price).trim() !== "") e.priceCents = parseMoneyToCents(row.price) ?? "invalid";
  if (row.isbn !== undefined && String(row.isbn).trim() !== "" && row.isbn !== (item.proposal?.isbn || "")) {
    const n = normalizeIsbn(row.isbn);
    e.isbn = n.status === "valid" ? n.isbn13 : "invalid";
  }
  if (row.format !== undefined && String(row.format).trim() !== "") e.format = normalizeFormat(row.format) || "invalid";
  if (row.category !== undefined && String(row.category).trim() !== "") {
    const wanted = String(row.category).split(/[,;/]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const genres = SITE_GENRES.filter((g) => wanted.includes(g.toLowerCase()));
    e.genres = genres.length === wanted.length ? genres : "invalid";
  }
  if (row.description !== undefined && String(row.description).trim() !== "") e.description = toPlainText(row.description, 1500);
  item.edits = { ...item.edits, ...e };
  item.decision = /^approve/i.test(String(row.decision || "").trim()) ? "Approve" : /^skip|^no/i.test(String(row.decision || "").trim()) ? "Skip" : "";
}

/**
 * Builds the proposal (exactly what would be applied), the list of missing information, and
 * the plain-language "what we'll do" line. Pure function of the item + catalog + config.
 */
export function buildProposal(item, site, config) {
  const missing = [];
  const notes = [...item.flags];
  const e = item.edits;
  const md = item.metadata?.fields || null;
  const book = item.match?.bookId ? site.find(item.match.bookId) : item.bookId ? site.find(item.bookId) : null;
  const L = item.line || {};
  if (e.copies === "invalid") missing.push("Copies must be a whole number.");
  if (e.priceCents === "invalid") missing.push("Price must look like 18.99.");
  if (e.isbn === "invalid") missing.push("That ISBN isn't valid — check the digits.");
  if (e.format === "invalid") missing.push("Format should be Paperback or Hardcover.");
  if (e.genres === "invalid") missing.push(`Category must be one of: ${SITE_GENRES.join(", ")}.`);
  for (const w of item.metadata?.warnings || []) notes.push(w);
  for (const p of L.problems || []) {
    if (p === "isbn-not-in-document-text") notes.push("Double-check the ISBN against the order — it didn't match the PDF's text exactly.");
    if (p === "low-confidence-reading") notes.push("Part of this line was hard to read — double-check it.");
  }

  const genres = Array.isArray(e.genres) ? e.genres : book?.genres?.length ? book.genres : item.metadata ? item.metadata.genres || [] : [];
  const priceFromDoc = L.sellingPriceCents || (config.pricing?.useSuggestedRetail && L.suggestedRetailCents) || null;
  const docQty = L.lineStatus ? receivedQuantity(L) : null;
  let proposal, summary, noChange = false;

  if (item.kind === "description") {
    const synopsis = e.description || item.description?.text || null;
    if (!synopsis) missing.push(item.description?.status === "insufficient" ? "No description source was found — type a short description to use one." : item.description?.status === "unavailable" ? "Automatic descriptions aren't switched on yet — type one, or wait." : "Description is still being written.");
    proposal = { action: "update", bookId: item.bookId, synopsis, genres: Array.isArray(e.genres) ? e.genres : undefined, useCover: true };
    summary = book?.cover ? "Replace the short description" : "Replace the short description and add a cover";
  } else if (item.kind === "reconcile" && item.match?.type === "existing-edition") {
    noChange = true;
    proposal = { action: "none", bookId: item.match.bookId };
    summary = "Already on the site";
  } else if (item.match && ["existing-edition", "fill-isbn"].includes(item.match.type) || item.kind === "correction") {
    const target = book;
    const history = item.kind === "correction" || e.copies !== undefined ? null : item.order?.history;
    const onSite = target?.stockCount !== undefined;
    const hasPrice = target?.formats?.length > 0;
    let qty = item.kind === "correction" ? item.correctionDelta : e.copies ?? docQty;
    const counted = history === "counted" && onSite;
    if (counted) {
      qty = null;
      noChange = hasPrice;
      notes.push(`This order was already counted (${target.stockCount} ${target.stockCount === 1 ? "copy" : "copies"}), so no copies are added.`);
    } else if (history === "held" || (onSite && ["old", "undated"].includes(history))) {
      qty = null;
      missing.push(history === "held" ? "This order shows nothing shipped and may have been replaced. If these books arrived, type how many in Copies. If not, choose Skip."
        : history === "old" ? "This order is from before the last full count, so it may already be counted. If these are extra copies, type how many in Copies. If not, choose Skip."
          : "There's no order date, so we can't tell if these were already counted. If they're new, type how many arrived in Copies. If not, choose Skip.");
    }
    if (["cancelled", "returned", "backordered"].includes(L.lineStatus) && item.kind !== "correction" && e.copies === undefined) {
      noChange = true;
      notes.push(`Marked ${L.lineStatus} on this order, so no copies are added.`);
    }
    if (!counted && !missing.length && (qty === null || qty === undefined)) missing.push(L.lineStatus === "ordered" ? `Ordered ${L.qtyOrdered ?? "?"} — how many arrived?` : "How many copies arrived?");
    const priceCents = Number.isInteger(e.priceCents) ? e.priceCents : null;
    if (!hasPrice && !priceCents && !noChange) missing.push("Your selling price (this book has none yet).");
    const format = normalizeFormat(target?.binding) || (e.format !== "invalid" && e.format) || L.format || null;
    if (!hasPrice && !noChange && !FORMAT_LABELS[format]) missing.push("Format (Paperback or Hardcover).");
    const goesLive = target?.status === "review" && !noChange;
    if (goesLive && !target.cover && !usableCover(item) && !site.hasCoverFile(target.isbn)) missing.push(NO_COVER);
    if (goesLive) notes.push(WEIGHT_NOTE);
    proposal = {
      action: "restock",
      bookId: target?.id || item.match?.bookId,
      qtyToAdd: typeof qty === "number" ? qty : null,
      priceCents: priceCents && (!hasPrice || priceCents !== target.formats[0].priceCents) ? priceCents : null,
      synopsis: e.description && e.description !== target?.synopsis ? e.description : undefined,
      genres: Array.isArray(e.genres) ? e.genres : undefined,
      fillIsbn: item.match?.type === "fill-isbn" ? L.isbn13 : undefined,
      format,
      publish: true,
    };
    // No running total here: the catalog holds copies received, and the store subtracts online sales itself.
    summary = noChange ? "No copies to add" : counted ? "Set the price and put it in the shop" : typeof qty === "number"
      ? `${qty >= 0 ? "Add" : "Remove"} ${Math.abs(qty)} ${Math.abs(qty) === 1 ? "copy" : "copies"}${proposal.priceCents ? `, price ${centsToDollars(proposal.priceCents)}` : ""}`
      : "Add copies";
    if (item.match?.type === "fill-isbn") { summary += " and save its ISBN"; notes.push(item.match.reason); }
    // The store ignores a lower catalog count once a book has sold online, and a later restock would then go missing.
    if (item.kind === "correction" && qty < 0) missing.push(`${-qty} too many ${qty === -1 ? "was" : "were"} counted. Noah takes ${qty === -1 ? "it" : "them"} off by hand ("Correcting stock" in the website's README), then chooses Skip.`);
  } else if (["cancelled", "returned", "backordered"].includes(L.lineStatus) && item.kind !== "reconcile" && e.copies === undefined) {
    // Nothing arrived, so there is nothing to list. If a later document shows it shipped, the same
    // order line updates this item and it becomes a normal new book.
    noChange = true;
    proposal = { action: "none" };
    summary = "No copies to add";
    notes.push(`Marked ${L.lineStatus} on this order, so nothing is added. If copies did arrive, type them in Copies.`);
  } else {
    // New listing (possibly a different edition of a listed title).
    const isbn = e.isbn && e.isbn !== "invalid" ? e.isbn : L.isbn13;
    if (!isbn) missing.push(L.isbnStatus === "invalid" ? "The ISBN on the order isn't valid — type the correct ISBN." : "ISBN (couldn't be read from the order).");
    const format = e.format && e.format !== "invalid" ? e.format : L.format || normalizeFormat(md?.format);
    if (!FORMAT_LABELS[format]) missing.push(format === "ebook" || format === "audiobook" ? "This looks like an ebook/audiobook — Skip it unless it's a physical copy." : "Format (Paperback or Hardcover).");
    const qty = e.copies ?? (item.kind === "reconcile" ? null : docQty);
    if (qty === null || qty === undefined) {
      missing.push(item.kind === "reconcile" ? "How many do you have right now? (old orders don't tell us)" : L.lineStatus === "ordered" ? `Ordered ${L.qtyOrdered ?? "?"} — how many arrived?` : "How many copies arrived?");
    } else if (qty === 0) missing.push("Copies is 0 — enter how many you have, or Skip.");
    const priceCents = Number.isInteger(e.priceCents) ? e.priceCents : priceFromDoc;
    if (!priceCents) missing.push(L.suggestedRetailCents ? `Your selling price (the order lists ${centsToDollars(L.suggestedRetailCents)} retail).` : "Your selling price.");
    const synopsis = e.description || item.description?.text || null;
    if (!synopsis) missing.push(item.description?.status === "insufficient" ? "A short description (we couldn't find enough info to write one)." : item.description?.status === "failed" ? "A short description (ours didn't pass our checks)." : item.description?.status === "unavailable" ? "A short description (automatic descriptions aren't switched on yet — type one, or wait)." : "A short description (we'll draft one once the book is identified, or type your own).");
    const title = md?.title && md.title.length < 160 ? md.title : L.title;
    const author = md?.authors?.length ? md.authors.slice(0, 3).join(", ") : L.author;
    if (!title) missing.push("Book title.");
    if (!author) notes.push("No author found — it will show as “Author to be confirmed”.");
    if (isbn && !item.enrich.pending && !usableCover(item) && !site.hasCoverFile(isbn)) missing.push(NO_COVER);
    notes.push(WEIGHT_NOTE);
    for (const n of item.cover?.notes || []) if (item.cover.status !== "missing") notes.push(n);
    if (item.match?.type === "other-edition") notes.push(item.match.reason);
    if (item.match?.type === "possible-match") notes.push(`${item.match.reason} Approve to add it as its own book, or Skip.`);
    proposal = {
      action: "add",
      isbn, title: toPlainText(title, 300), author: toPlainText(author, 300) || null, format, genres,
      qty: typeof qty === "number" ? qty : null,
      priceCents: priceCents || null,
      synopsis,
      publisher: toPlainText(md?.publisher, 200) || null,
      publicationDate: md?.publicationDate || null,
      pageCount: md?.pageCount || null,
      language: md?.language || null,
      useCover: true,
    };
    summary = item.match?.type === "other-edition" ? "Add as a separate edition" : item.kind === "reconcile" ? "Missing from the site — add it?" : "Add new book";
  }

  item.proposal = proposal;
  item.missing = missing;
  item.notes = [...new Set(notes)];
  item.summary = summary;
  item.noChange = noChange;
  item.book = book ? { id: book.id, title: book.title, slug: book.slug, stockCount: book.stockCount, priceCents: book.formats?.[0]?.priceCents ?? null, synopsis: book.synopsis, status: book.status } : null;
  return item;
}

export function proposalFingerprint(item) {
  return fingerprint(item.proposal);
}


/**
 * Decides the status after edits and enrichment. Approval only counts when nothing is missing,
 * and it is bound to the exact proposal: if the proposal changes later, approval is cleared.
 */
export function decide(item) {
  const fp = proposalFingerprint(item);
  item.readyToApply = false;
  // Merged into the live branch: frozen. Live-site verification decides "Published".
  if (item.merged) return (item.status = item.published ? STATUS.PUBLISHED : STATUS.APPROVED, item);
  if (item.enrich.pending) return (item.status = STATUS.PROCESSING, item);
  if (item.decision === "Skip") { item.approvedFingerprint = null; return (item.status = STATUS.SKIPPED, item); }
  if (item.noChange) return (item.status = STATUS.NOCHANGE, item);
  if (item.missing.length) {
    if (item.decision === "Approve") item.notes.unshift("Approval is on hold until the missing information is filled in.");
    item.approvedFingerprint = null;
    return (item.status = STATUS.NEEDS, item);
  }
  if (item.decision === "Approve") {
    if (item.approvedFingerprint && item.approvedFingerprint !== fp) {
      // Something important changed after approval (price, copies, description, ISBN...).
      item.notes.unshift("Changed after it was approved — please review and approve again.");
      item.decision = "";
      item.approvedFingerprint = null;
      item.clearDecisionInSheet = true;
      return (item.status = STATUS.READY, item);
    }
    if (item.approvedFingerprint !== fp) item.approvedAt = new Date().toISOString();
    item.approvedFingerprint = fp;
    item.readyToApply = true;
    return (item.status = STATUS.READY, item); // becomes "Approved" once it's on the preview branch
  }
  item.approvedFingerprint = null;
  return (item.status = STATUS.READY, item);
}
