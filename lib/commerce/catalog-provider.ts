import { getAllBooks, getAllGenres, getTee } from "../catalog";
import { databaseUrl, paymentMode } from "../checkout/config";
import { readInventory, settleOverdueOrders } from "../checkout/orders";
import { availabilityForStock } from "../stock";
import type { Book } from "../types";
import type { CommerceProvider } from "./types";

/**
 * Catalog details from `lib/catalog.ts`, with stock counts from the database once online sales are
 * connected. If the database can't be reached the catalog's own counts are shown; checkout always
 * re-checks real stock before anyone can pay.
 */
async function booksWithLiveStock(): Promise<Book[]> {
  const books = getAllBooks();
  const mode = paymentMode();
  if (!mode || !databaseUrl()) return books;
  try {
    await settleOverdueOrders(mode); // copies held for a checkout nobody finished go back on sale
    const inventory = await readInventory(mode);
    return books.map((book) => {
      const row = book.isbn ? inventory.get(book.isbn) : undefined;
      if (!row || book.stockCount === undefined) return book;
      const stockCount = row.available + Math.max(0, book.stockCount - row.received);
      return { ...book, stockCount, availability: availabilityForStock(stockCount) };
    });
  } catch (err) {
    console.error("[shop] live stock unavailable, showing catalog counts", err);
    return books;
  }
}

export const catalogProvider: CommerceProvider = {
  listBooks: booksWithLiveStock,
  async getBook(slug) {
    return (await booksWithLiveStock()).find((b) => b.slug === slug) ?? null;
  },
  async listGenres() {
    return getAllGenres();
  },
  async getApparel(slug) {
    const tee = getTee();
    return tee.slug === slug ? tee : null;
  },
};
