// Website adapter for the Off the Page storefront (Next.js, static catalog in data/books.json).
// Reuses the site's own stock rule (lib/stock.ts) and cover pipeline (tools/catalog-cover.mjs).
// Every change is appended to data/catalog-changes.jsonl with before/after values so it can be
// traced to the order line that caused it and reversed exactly. No order documents, costs, or
// order numbers are ever written here — this repository is public.
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { isValidIsbn13 } from "../isbn.mjs";
import { slugify, stableId, titleKey } from "../text.mjs";
import { SITE_GENRES } from "../metadata/index.mjs";
import { coverBytes } from "../covers.mjs";

export const FORMAT_LABELS = { paperback: "Paperback", hardcover: "Hardcover", "mass-market": "Mass market paperback", "board-book": "Board book", spiral: "Spiral-bound", flexibound: "Flexibound", "boxed-set": "Boxed set" };
const formatId = (f) => (f === "mass-market" ? "mass-market-paperback" : f); // the ids the site already uses
const LEAK = /catalog_review|bookdepot|per the client|line ?key|item_[0-9a-f]{6}|order (no\.?|number|#) ?\d|unit cost|wholesale/i;

export class ApplyError extends Error {}

export async function openSite(repoDir) {
  const stock = await import(pathToFileURL(path.join(repoDir, "lib", "stock.ts")).href);
  const coverTool = await import(pathToFileURL(path.join(repoDir, "tools", "catalog-cover.mjs")).href);
  const booksPath = path.join(repoDir, "data", "books.json");
  const changesPath = path.join(repoDir, "data", "catalog-changes.jsonl");
  const books = JSON.parse(await readFile(booksPath, "utf8"));
  let changes = [];
  try {
    changes = (await readFile(changesPath, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch { /* none yet */ }
  const baseline = validateBooks(books, null, stock).map((p) => p.key);
  // Cover files are only checked for covers the agent sets; existing site covers are left as they are.
  const coverAtOpen = new Map(books.map((b) => [b.id, b.cover?.src ?? null]));

  const site = {
    repoDir,
    books,
    changes,
    newChanges: [],
    availabilityForStock: stock.availabilityForStock,

    /** A cover someone added by hand as tools/originals/catalog/<isbn>.jpg. */
    hasCoverFile(isbn) { return Boolean(isbn) && existsSync(coverFile(isbn)); },

    /** Changes currently in effect for an item (applied and not reverted). */
    activeChangesFor(itemId) {
      const reverted = new Set(site.changes.filter((c) => c.kind === "revert").map((c) => c.reverts));
      return site.changes.filter((c) => c.itemId === itemId && c.kind !== "revert" && !reverted.has(c.changeId));
    },

    find(bookId) { return site.books.find((b) => b.id === bookId); },

    /** Applies one approved proposal. Returns the change record. Idempotent per item. */
    async apply(item) {
      const already = site.activeChangesFor(item.id);
      if (already.length) return { skipped: true, change: already[already.length - 1] };
      const p = item.proposal;
      // Stable timestamp (the approval time) so re-applying the same approval gives identical output.
      const now = item.approvedAt || new Date().toISOString();
      const base = { itemId: item.id, lineKeys: item.lineKeys || [], approvedFingerprint: item.approvedFingerprint, appliedAt: now };

      if (p.action === "add") {
        if (!p.isbn || !isValidIsbn13(p.isbn)) throw new ApplyError("A valid ISBN is required to add a book.");
        if (site.books.some((b) => b.isbn === p.isbn)) throw new ApplyError("This ISBN is already on the site.");
        if (!FORMAT_LABELS[p.format]) throw new ApplyError("Format must be paperback or hardcover (or another physical format).");
        if (!p.priceCents) throw new ApplyError("A selling price is required to add a book.");
        const qty = p.qty ?? 0;
        let slug = slugify(String(p.title).split(":")[0]);
        if (site.books.some((b) => b.slug === slug)) slug = `${slug}-${p.format}`;
        if (site.books.some((b) => b.slug === slug)) slug = `${slug}-${p.isbn.slice(-4)}`;
        const book = {
          kind: "book",
          id: `book-${slug}`,
          slug,
          title: p.title,
          author: p.author || "Author to be confirmed",
          genres: p.genres,
          synopsis: p.synopsis,
        };
        const cover = await buildCover(item, p.isbn, `${p.title} by ${book.author}`);
        if (!cover) throw new ApplyError("A cover picture is needed before this book can go in the shop.");
        book.cover = cover;
        Object.assign(book, {
          formats: [{ id: formatId(p.format), label: FORMAT_LABELS[p.format], priceCents: p.priceCents }],
          isbn: p.isbn,
          stockCount: qty,
          ...(p.publisher ? { publisher: p.publisher } : {}),
          ...(p.publicationDate ? { publicationDate: p.publicationDate } : {}),
          ...(p.pageCount ? { pageCount: p.pageCount } : {}),
          ...(p.language ? { language: p.language } : {}),
          availability: stock.availabilityForStock(qty),
          demoPricing: false,
          status: qty > 0 ? "published" : "review",
        });
        site.books.push(book);
        return record({ ...base, kind: "add", bookId: book.id, isbn: p.isbn, before: null, after: structuredClone(book) });
      }

      const book = site.find(p.bookId);
      if (!book) throw new ApplyError("The book this update is for is no longer on the site.");
      const before = {}, after = {};
      const set = (field, value) => {
        if (isDeepStrictEqual(book[field], value)) return;
        before[field] = structuredClone(book[field] ?? null);
        after[field] = structuredClone(value);
        if (value === null) delete book[field]; else book[field] = value;
      };

      if (p.action === "restock" || p.action === "update") {
        if (p.qtyToAdd) {
          // Negative only for an approved correction of an earlier, over-counted order line.
          if (!Number.isInteger(p.qtyToAdd) || Math.abs(p.qtyToAdd) > 500) throw new ApplyError("Copies to add must be a whole number.");
          const newStock = (book.stockCount ?? 0) + p.qtyToAdd;
          if (newStock < 0) throw new ApplyError("This would make the stock count negative.");
          set("stockCount", newStock);
          set("availability", stock.availabilityForStock(newStock));
        }
        if (p.priceCents && (!book.formats.length || book.formats[0].priceCents !== p.priceCents)) {
          const current = book.formats[0];
          if (!current && !FORMAT_LABELS[p.format]) throw new ApplyError("Format is needed to set a price on this book.");
          set("formats", [{ ...(current || { id: formatId(p.format), label: FORMAT_LABELS[p.format] }), priceCents: p.priceCents }, ...book.formats.slice(1)]);
          if (book.binding) set("binding", null); // only drafts carry it
          set("demoPricing", false);
        }
        if (p.synopsis && p.synopsis !== book.synopsis) set("synopsis", p.synopsis);
        if (p.genres?.length && !isDeepStrictEqual(p.genres, book.genres)) set("genres", p.genres);
        if (p.fillIsbn && !book.isbn) set("isbn", p.fillIsbn);
        if (!book.cover && book.isbn) {
          const cover = await buildCover(item, book.isbn, `${book.title} by ${book.author}`);
          if (cover) set("cover", cover);
        }
        const sellable = book.formats.length > 0 && book.formats[0].priceCents > 0 && (book.stockCount ?? 0) > 0;
        if (book.status === "review" && sellable && p.publish) {
          if (!book.cover) throw new ApplyError("A cover picture is needed before this book can go in the shop.");
          set("status", "published");
        }
        if (!Object.keys(after).length) return { skipped: true, change: null, noop: true };
        return record({ ...base, kind: p.action, bookId: book.id, isbn: book.isbn || null, before, after });
      }
      throw new ApplyError(`Unknown action ${p.action}`);
    },

    /** Reverses one change exactly; refuses if the fields were edited since. */
    revert(changeId, { reason = "manual" } = {}) {
      const ch = site.changes.find((c) => c.changeId === changeId);
      if (!ch) throw new ApplyError(`No change ${changeId}`);
      if (site.changes.some((c) => c.kind === "revert" && c.reverts === changeId)) return { skipped: true };
      if (ch.kind === "add") {
        const idx = site.books.findIndex((b) => b.id === ch.bookId);
        if (idx === -1) throw new ApplyError("That book is no longer on the site.");
        const cur = site.books[idx];
        if (cur.stockCount !== ch.after.stockCount || cur.formats?.[0]?.priceCents !== ch.after.formats?.[0]?.priceCents) {
          throw new ApplyError("This book was changed after it was added; undo the later changes first.");
        }
        site.books.splice(idx, 1);
      } else {
        const book = site.find(ch.bookId);
        if (!book) throw new ApplyError("That book is no longer on the site.");
        for (const [k, v] of Object.entries(ch.after)) {
          if (!isDeepStrictEqual(book[k] ?? null, v)) throw new ApplyError(`"${k}" was changed again after this update; undo the later change first.`);
        }
        for (const [k, v] of Object.entries(ch.before)) { if (v === null) delete book[k]; else book[k] = v; }
      }
      return record({ kind: "revert", reverts: changeId, itemId: ch.itemId, bookId: ch.bookId, reason, appliedAt: new Date().toISOString() });
    },

    /** Problems introduced compared with how the catalog looked when opened. */
    async validate() {
      const problems = validateBooks(site.books, repoDir, stock).filter((p) => !baseline.includes(p.key));
      for (const b of site.books) {
        if (b.cover?.src && coverAtOpen.get(b.id) !== b.cover.src) {
          try { await access(path.join(repoDir, "public", b.cover.src)); } catch { problems.push({ key: `cover:${b.id}`, message: `${b.title}: cover file missing` }); }
        }
      }
      return problems;
    },

    async save() {
      await writeFile(booksPath, JSON.stringify(site.books, null, 2) + "\n");
      if (site.newChanges.length) {
        const existing = await readFile(changesPath, "utf8").catch(() => "");
        await writeFile(changesPath, existing + site.newChanges.map((c) => JSON.stringify(c)).join("\n") + "\n");
      }
      // Served by the website, so anyone can ask a deployed build which changes it contains.
      const undone = new Set(site.changes.filter((c) => c.kind === "revert").map((c) => c.reverts));
      const ids = site.changes.filter((c) => c.kind !== "revert" && !undone.has(c.changeId)).map((c) => c.changeId);
      if (site.newChanges.length) await writeFile(path.join(repoDir, "public", "catalog-updates.json"), JSON.stringify(ids, null, 1) + "\n");
    },
  };

  function coverFile(isbn) { return path.join(repoDir, "tools", "originals", "catalog", `${isbn}.jpg`); }

  /** Builds the site's cover sizes from the found cover, or from one added by hand. Null if there is neither. */
  async function buildCover(item, isbn, alt) {
    const bytes = ["ok", "low-res"].includes(item.cover?.status) ? await coverBytes(item.cover) : null;
    if (bytes) {
      await mkdir(path.dirname(coverFile(isbn)), { recursive: true });
      await writeFile(coverFile(isbn), bytes);
    } else if (!site.hasCoverFile(isbn)) return null;
    const built = await coverTool.buildCatalogCover(coverFile(isbn), isbn, path.join(repoDir, "public", "images"));
    return { src: built.src, width: built.width, height: built.height, alt };
  }

  function record(change) {
    const c = { changeId: stableId("chg", change.itemId, change.kind, change.appliedAt, site.changes.length), ...change };
    site.changes.push(c);
    site.newChanges.push(c);
    return { skipped: false, change: c };
  }

  return site;
}

export function validateBooks(books, _repoDir, stock) {
  const problems = [];
  const seen = { id: new Map(), slug: new Map(), isbn: new Map() };
  for (const b of books) {
    for (const k of ["id", "slug", "isbn"]) {
      if (!b[k]) continue;
      if (seen[k].has(b[k])) problems.push({ key: `dup-${k}:${b[k]}`, message: `Duplicate ${k} ${b[k]}` });
      seen[k].set(b[k], true);
    }
    if (b.kind !== "book") problems.push({ key: `kind:${b.id}`, message: `${b.id}: kind must be "book"` });
    if (!b.title || !b.author) problems.push({ key: `name:${b.id}`, message: `${b.id}: title and author required` });
    if (b.isbn && !isValidIsbn13(b.isbn)) problems.push({ key: `isbn:${b.id}`, message: `${b.id}: invalid ISBN` });
    if (!["published", "review"].includes(b.status)) problems.push({ key: `status:${b.id}`, message: `${b.id}: bad status` });
    if (b.status === "published" && !(b.formats?.length && b.formats.every((f) => Number.isInteger(f.priceCents) && f.priceCents > 0))) {
      problems.push({ key: `price:${b.id}`, message: `${b.title}: published without a price` });
    }
    if (b.status === "published" && !b.cover) problems.push({ key: `nocover:${b.id}`, message: `${b.title}: published without a cover` });
    if (b.status === "review" && b.formats?.length) problems.push({ key: `draftprice:${b.id}`, message: `${b.title}: a draft can't have a price` });
    if (b.stockCount !== undefined) {
      if (!Number.isInteger(b.stockCount) || b.stockCount < 0) problems.push({ key: `stock:${b.id}`, message: `${b.title}: bad stock count` });
      else if (stock && b.availability !== stock.availabilityForStock(b.stockCount)) problems.push({ key: `avail:${b.id}`, message: `${b.title}: availability doesn't match stock` });
    }
    if (typeof b.synopsis !== "string" || !b.synopsis.trim()) problems.push({ key: `syn:${b.id}`, message: `${b.title}: description missing` });
    else {
      if (/[<>]/.test(b.synopsis) || b.synopsis.length > 1500) problems.push({ key: `synfmt:${b.id}`, message: `${b.title}: description has HTML or is too long` });
      if (LEAK.test(b.synopsis)) problems.push({ key: `synleak:${b.id}`, message: `${b.title}: description mentions internal/order details` });
    }
    if (JSON.stringify(b).includes("\u2014")) problems.push({ key: `dash:${b.id}`, message: `${b.title}: has an em dash` });
    for (const g of b.genres || []) if (!SITE_GENRES.includes(g)) problems.push({ key: `genre:${b.id}:${g}`, message: `${b.title}: unknown category "${g}"` });
  }
  return problems;
}

/** Title key index, used by matching to reason about editions. */
export function titleIndex(books) {
  const m = new Map();
  for (const b of books) { const k = titleKey(b.title); if (!m.has(k)) m.set(k, []); m.get(k).push(b); }
  return m;
}
