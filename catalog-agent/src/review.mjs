// The Mandy-facing "Books" tab: one row per item, plain wording, editable columns marked.
// Rows are matched back to items by the Ref column (a durable id), never by row number,
// so sorting, filtering, or inserting rows is safe.
import { centsToDollars } from "./text.mjs";
import { FORMAT_LABELS } from "./site/catalog.mjs";
import { STATUS } from "./items.mjs";

export const COLUMNS = [
  { key: "status", header: "Status", width: 130 },
  { key: "book", header: "Book", width: 220 },
  { key: "author", header: "Author", width: 140 },
  { key: "format", header: "Format", width: 95, editable: true },
  { key: "isbn", header: "ISBN", width: 120, editable: true },
  { key: "action", header: "What we'll do", width: 200 },
  { key: "copies", header: "Copies", width: 70, editable: true },
  { key: "price", header: "Your price", width: 85, editable: true },
  { key: "category", header: "Category", width: 140, editable: true },
  { key: "description", header: "Description", width: 320, editable: true },
  { key: "needs", header: "Needs from you", width: 240 },
  { key: "decision", header: "Decision", width: 95, editable: true },
  { key: "cover", header: "Cover", width: 70 },
  { key: "source", header: "From", width: 150 },
  { key: "link", header: "See it", width: 110 },
  { key: "ref", header: "Ref", width: 60 },
];
export const EDITABLE = COLUMNS.filter((c) => c.editable).map((c) => c.key);
export const DECISIONS = ["Approve", "Skip"];

const STATUS_ORDER = [STATUS.NEEDS, STATUS.READY, STATUS.PROCESSING, STATUS.FAILED, STATUS.APPROVED, STATUS.PUBLISHED, STATUS.NOCHANGE, STATUS.SKIPPED];

export function itemToRow(item, { previewUrl, liveUrl } = {}) {
  const p = item.proposal || {};
  const L = item.line || {};
  const isUpdate = p.action !== "add";
  const fmt = p.format || L.format || item.book?.format;
  const src = item.sources?.[0];
  const needs = [...(item.missing || []), ...(item.notes || [])];
  const slug = item.applied?.slug || item.book?.slug;
  const link = item.published && liveUrl && slug ? `${liveUrl}/product/${slug}` : item.applied && previewUrl && slug ? `${previewUrl}/product/${slug}` : "";
  return {
    ref: item.id,
    status: item.status,
    book: (isUpdate && item.book?.title) || p.title || L.title || "(title not readable)",
    author: (isUpdate && item.book ? undefined : p.author) || L.author || "",
    format: FORMAT_LABELS[fmt] || (fmt ? fmt : ""),
    isbn: p.isbn || p.fillIsbn || L.isbn13 || (L.isbnAsWritten ? `${L.isbnAsWritten} (?)` : ""),
    action: item.summary || "",
    copies: item.edits.copies ?? (p.action === "add" ? p.qty : p.qtyToAdd) ?? "",
    price: item.edits.priceCents && item.edits.priceCents !== "invalid" ? centsToDollars(item.edits.priceCents) : p.priceCents ? centsToDollars(p.priceCents) : item.book?.priceCents ? centsToDollars(item.book.priceCents) : "",
    category: (p.genres?.length ? p.genres : item.book ? [] : []).join(", "),
    description: item.edits.description || p.synopsis || (item.kind === "description" ? "" : item.book?.synopsis) || "",
    needs: needs.join(" "),
    decision: item.decision || "",
    cover: item.cover?.url && ["ok", "low-res"].includes(item.cover.status) ? item.cover.url : "",
    source: src ? `${src.fileName}${src.ref?.page ? `, page ${src.ref.page}` : ""}${src.ref?.label ? `, ${src.ref.label}` : ""}${item.sources.length > 1 ? ` (+${item.sources.length - 1} more)` : ""}` : item.kind === "description" ? "Description check" : "",
    sourceLink: src?.link || "",
    link,
  };
}

export function sortRows(rows) {
  return rows.slice().sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.book.localeCompare(b.book));
}

/** Uploads tab rows: one per file, so Mandy can see what happened to each upload. */
export function fileToRow(f) {
  return {
    file: f.name,
    uploaded: f.modifiedTime ? f.modifiedTime.slice(0, 10) : "",
    status: f.status,
    found: f.booksFound ?? "",
    note: f.userMessage || "",
  };
}
