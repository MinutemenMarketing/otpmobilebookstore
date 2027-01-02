import { getAllBooks, getTee } from "../catalog";
import { readMeasured } from "../checkout/measurements";
import type { ImportedMeasurements, Measurements } from "../types";

/** Everything the shop can mail, with what the store has measured and what an import found. */
export interface OwnerProduct {
  sku: string;
  title: string;
  detail: string;
  isBook: boolean;
  measured: Measurements | null;
  imported: ImportedMeasurements | null;
  /** What to suggest for "Media Mail OK" before anyone has checked the book. */
  suggestMediaMail: boolean;
}

export function sellableProducts(): Omit<OwnerProduct, "measured">[] {
  const books = getAllBooks().flatMap((book) => book.isbn ? [{
    sku: book.isbn, title: book.title, detail: `${book.formats.map((f) => f.label).join(", ")}, ISBN ${book.isbn}`, isBook: true,
    imported: book.measurements ?? null,
    // Journals and coloring books are mostly for filling in, and USPS wants reading matter.
    suggestMediaMail: !book.genres.includes("Stationery") && (book.pageCount ?? 8) >= 8,
  }] : []);
  const tee = getTee();
  const shirts = tee.variants.map((v) => ({
    sku: `${tee.slug}-${v.id}`, title: tee.name, detail: `Size ${v.size}`, isBook: false, imported: v.measurements ?? null, suggestMediaMail: false,
  }));
  return [...books.sort((a, b) => a.title.localeCompare(b.title)), ...shirts];
}

export async function listOwnerProducts(): Promise<OwnerProduct[]> {
  const measured = await readMeasured();
  return sellableProducts().map((product) => ({ ...product, measured: measured.get(product.sku) ?? null }));
}
