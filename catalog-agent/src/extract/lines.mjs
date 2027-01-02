// The common shape every extractor produces, plus the deterministic checks applied to all of
// them (AI output included): ISBN checksum, quantity/price sanity, non-book detection, status.
import { normalizeIsbn } from "../isbn.mjs";
import { parseMoneyToCents, parseQuantity, toPlainText } from "../text.mjs";

export const FORMATS = ["paperback", "hardcover", "mass-market", "board-book", "spiral", "flexibound", "boxed-set", "ebook", "audiobook", "other"];
export const LINE_STATUSES = ["ordered", "shipped", "received", "cancelled", "returned", "backordered", "unknown"];

const NON_BOOK = /\b(shipping|freight|postage|delivery|handling|sales tax|tax|vat|discount|coupon|promo|credit|subtotal|sub-total|total|balance|payment|deposit|fee|gift card|gift wrap|tote|bag|mug|t-?shirt|tee|hoodie|candle|sticker|pin|poster|bookmark|bookend|display|rack|shelf|box)\b/i;

export function normalizeFormat(raw) {
  const s = String(raw || "").toLowerCase();
  if (!s.trim()) return null;
  if (/audio|cd\b|mp3/.test(s)) return "audiobook";
  if (/e-?book|kindle|epub|digital/.test(s)) return "ebook";
  if (/board/.test(s)) return "board-book";
  if (/mass|mmpb|\bmm\b/.test(s)) return "mass-market";
  if (/spiral/.test(s)) return "spiral";
  if (/flexi/.test(s)) return "flexibound";
  if (/box(ed)? ?-?set/.test(s)) return "boxed-set";
  if (/hard|\bhc\b|cloth|\bhb\b|library binding/.test(s)) return "hardcover";
  if (/paper|\bpb\b|soft|trade|\btp\b|\bpbk\b/.test(s)) return "paperback";
  return "other";
}

export function normalizeLineStatus(raw) {
  const s = String(raw || "").toLowerCase();
  if (/cancel/.test(s)) return "cancelled";
  if (/return|refund/.test(s)) return "returned";
  if (/back.?order|out of stock|unavailable|pending stock/.test(s)) return "backordered";
  if (/receiv|deliver/.test(s)) return "received";
  if (/ship|fulfill|dispatch/.test(s)) return "shipped";
  if (/order|confirm|placed/.test(s)) return "ordered";
  return "unknown";
}

/**
 * Validates and normalizes one raw line from any extractor. Never throws: problems are recorded
 * on the line so one bad row can't sink the rest of the document.
 */
export function finalizeLine(raw, sourceRef) {
  const problems = [];
  const title = toPlainText(raw.title, 300);
  const author = toPlainText(raw.author, 200) || null;
  const isbnInfo = normalizeIsbn(raw.isbn);
  if (isbnInfo.status === "invalid") problems.push("isbn-invalid");
  if (isbnInfo.status === "missing") problems.push("isbn-missing");

  const qtyOrdered = parseQuantity(raw.qtyOrdered);
  const qtyShipped = parseQuantity(raw.qtyShipped);
  const qtyReceived = parseQuantity(raw.qtyReceived);
  let lineStatus = LINE_STATUSES.includes(raw.lineStatus) ? raw.lineStatus : normalizeLineStatus(raw.lineStatus);
  if (lineStatus === "unknown") {
    if (qtyReceived !== null) lineStatus = "received";
    else if (qtyShipped !== null) lineStatus = qtyShipped === 0 && (qtyOrdered ?? 0) > 0 ? "backordered" : "shipped";
  }

  const label = `${title} ${raw.sku || ""}`;
  const looksNonBook = NON_BOOK.test(label) && isbnInfo.status !== "valid";
  const isBook = raw.isBook === false ? false : !looksNonBook && Boolean(title || isbnInfo.isbn13);
  const format = FORMATS.includes(raw.format) ? raw.format : normalizeFormat(raw.format);
  if (format === "ebook" || format === "audiobook") problems.push("not-a-physical-book");

  return {
    title,
    author,
    isbn13: isbnInfo.isbn13,
    isbnStatus: isbnInfo.status,
    isbnAsWritten: raw.isbn ? String(raw.isbn).trim().slice(0, 40) : null,
    // Supplier SKUs are kept separately and never treated as ISBNs.
    sku: raw.sku ? String(raw.sku).trim().slice(0, 60) : null,
    format,
    edition: toPlainText(raw.edition, 120) || null,
    qtyOrdered,
    qtyShipped,
    qtyReceived,
    lineStatus,
    unitCostCents: parseMoneyToCents(raw.unitCost),
    suggestedRetailCents: parseMoneyToCents(raw.suggestedRetail),
    sellingPriceCents: parseMoneyToCents(raw.sellingPrice),
    isBook,
    nonBookReason: isBook ? null : looksNonBook ? "looks like a fee, total, or merchandise line" : raw.nonBookReason || "not a book",
    confidence: typeof raw.confidence === "number" ? raw.confidence : 1,
    sourceRef: sourceRef || raw.sourceRef || null,
    problems,
  };
}

/** Copies actually expected to be on hand from this line (null = unknown, ask a person). */
export function receivedQuantity(line) {
  if (["cancelled", "returned", "backordered"].includes(line.lineStatus)) return 0;
  if (line.qtyReceived !== null) return line.qtyReceived;
  if (line.qtyShipped !== null) return line.qtyShipped;
  return null; // ordered only: an order confirmation doesn't prove the books arrived
}
