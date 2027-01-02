import { unstable_cache } from "next/cache";
import { getAllBooks, getAllGenres, getTee } from "../catalog";
import { databaseUrl, paymentMode, type PaymentMode } from "../checkout/config";
import { readInventory, settleOverdueOrders } from "../checkout/orders";
import { availabilityForStock } from "../stock";
import type { Book } from "../types";
import type { CommerceProvider } from "./types";

type StockCounts = [sku: string, counts: { received: number; available: number }][];

async function readCounts(mode: PaymentMode): Promise<StockCounts> {
  await settleOverdueOrders(mode); // copies held for a checkout nobody finished go back on sale
  return [...(await readInventory(mode))];
}

/**
 * One stock lookup a minute, however many people visit. The checkout and payment routes call
 * `revalidatePath("/", "layout")` on every stock change, which clears this too. Only the counts are
 * kept: a cached catalog could outlive a deploy and show old prices.
 */
const readCountsCached = unstable_cache(readCounts, ["live-counts"], { revalidate: 60 });

/**
 * Catalog details from `lib/catalog.ts`, with stock counts from the database once online sales are
 * connected. If the database can't be reached the catalog's own counts are shown; checkout always
 * re-checks real stock before anyone can pay.
 */
async function booksWithLiveStock(lookUp = readCounts): Promise<Book[]> {
  const books = getAllBooks();
  const mode = paymentMode();
  if (!mode || !databaseUrl()) return books;
  try {
    const inventory = new Map(await lookUp(mode));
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
  listBooks: () => booksWithLiveStock(),
  listBooksCached: () => booksWithLiveStock(readCountsCached),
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
