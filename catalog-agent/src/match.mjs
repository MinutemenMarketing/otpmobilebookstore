// Matches an extracted line against the live catalog. Validated ISBN is the only automatic
// match. Title/author similarity only ever *suggests* a match and always goes to review.
// Different ISBNs are different editions/formats and are never merged into one listing.
import { authorsOverlap, jaccard, titleKey } from "./text.mjs";

const EDITION_WORDS = ["large print", "signed", "deluxe", "special edition", "collector", "anniversary", "illustrated", "box set", "boxed set", "stenciled", "exclusive", "first edition"];

export function editionFlags(...texts) {
  const s = texts.filter(Boolean).join(" ").toLowerCase();
  return EDITION_WORDS.filter((w) => s.includes(w));
}

export function bookFormat(book) {
  return book.formats?.[0]?.id || book.binding?.toLowerCase() || null;
}

/**
 * Returns { type, bookId?, candidates[], reason }
 *  type: "existing-edition"  same ISBN already listed (restock / no-op)
 *        "new"               nothing similar in the catalog
 *        "other-edition"     same title+author, different ISBN (new format/edition) -> separate listing, review
 *        "fill-isbn"         same title+author, catalog entry has no ISBN -> review
 *        "possible-match"    similar title, can't tell -> review
 */
export function matchLine(line, books) {
  if (line.isbn13) {
    const exact = books.find((b) => b.isbn === line.isbn13);
    if (exact) return { type: "existing-edition", bookId: exact.id, candidates: [exact.id], reason: "Same ISBN is already on the site." };
  }
  if (!line.title) return { type: line.isbn13 ? "new" : "possible-match", candidates: [], reason: line.isbn13 ? "ISBN not on the site." : "No title or ISBN." };

  const key = titleKey(line.title);
  const lineFlags = editionFlags(line.title, line.edition);
  const strong = [], weak = [];
  for (const b of books) {
    const sameTitle = titleKey(b.title) === key && key.length > 0;
    const sim = sameTitle ? 1 : jaccard(line.title, b.title);
    if (sim < 0.5) continue;
    const authorOk = !line.author || !b.author || /to be confirmed/i.test(b.author) ? null : authorsOverlap(line.author, b.author);
    if (sameTitle && authorOk !== false) strong.push({ b, authorOk });
    else if (authorOk !== false && sim >= 0.5) weak.push(b);
  }

  if (strong.length) {
    const noIsbn = strong.find(({ b }) => !b.isbn);
    if (noIsbn && !line.isbn13) return { type: "possible-match", bookId: noIsbn.b.id, candidates: strong.map(({ b }) => b.id), reason: "Same title is listed without an ISBN, and this line has none either." };
    if (noIsbn) return { type: "fill-isbn", bookId: noIsbn.b.id, candidates: strong.map(({ b }) => b.id), reason: "Same title is listed without an ISBN — this may be the same book." };
    if (!line.isbn13) return { type: "possible-match", bookId: strong[0].b.id, candidates: strong.map(({ b }) => b.id), reason: "Same title is on the site, but this line has no readable ISBN to confirm the edition." };
    const formats = strong.map(({ b }) => `${bookFormat(b) || "unknown format"}${editionFlags(b.title).length ? ` (${editionFlags(b.title).join(", ")})` : ""}`);
    return {
      type: "other-edition",
      bookId: strong[0].b.id,
      candidates: strong.map(({ b }) => b.id),
      reason: `A different edition is already listed (${formats.join("; ")}). This ISBN${line.format ? ` (${line.format}${lineFlags.length ? `, ${lineFlags.join(", ")}` : ""})` : ""} would be its own listing.`,
    };
  }
  if (weak.length) return { type: "possible-match", bookId: weak[0].id, candidates: weak.slice(0, 3).map((b) => b.id), reason: `Similar title on the site: "${weak[0].title}". Check it isn't the same book.` };
  return { type: "new", candidates: [], reason: "Not on the site yet." };
}
