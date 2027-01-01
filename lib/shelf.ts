import type { Book } from "./types";

export interface Shelf {
  /** The hero's "Featured now" books in the order they take turns: every available one, once. It runs
   * through the shelf from the far end, so the hero never shows a book from the rows just below it. */
  featured: Book[];
  /** Every published book once, shuffled, with sold-out books at the end. */
  books: Book[];
}

/** A number for this book under this seed. It depends on nothing else, so one book selling out never
 * moves the others. */
function rank(slug: string, seed: number): number {
  let h = seed ^ 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) h = Math.imul(h ^ slug.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const isAvailable = (book: Book) => book.availability !== "out-of-stock";

/** The Featured order for one visit. The same seed always gives the same shelf. */
export function shuffleShelf(books: Book[], seed: number): Shelf {
  const unique = new Map<string, Book>();
  for (const book of books) {
    if (book.status === "published" && !unique.has(book.slug)) unique.set(book.slug, book);
  }
  const shuffled = [...unique.values()]
    .map((book) => ({ book, soldOut: isAvailable(book) ? 0 : 1, rank: rank(book.slug, seed) }))
    .sort((a, b) => a.soldOut - b.soldOut || a.rank - b.rank || (a.book.slug < b.book.slug ? -1 : 1))
    .map(({ book }) => book);

  return { featured: shuffled.filter((book) => isAvailable(book) && book.cover).reverse(), books: shuffled };
}

let visitSeed: number | undefined;

/** The server sends a new seed with every load of the shop page. The browser keeps the first one until
 * a refresh, so the shelf stays put while someone opens a book, comes back, or uses the menu. */
export function keepVisitSeed(seed: number): number {
  if (typeof window === "undefined") return seed; // the server's memory is shared by every visitor
  return (visitSeed ??= seed);
}
