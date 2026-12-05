import type { Availability } from "./types";

/** At or below this many confirmed units, a book shows as "Limited stock" instead of "In stock". */
export const LOW_STOCK_THRESHOLD = 5;

/** Derives the customer-facing availability label from a confirmed physical unit count. Used
 * both when authoring catalog entries and at runtime, so a stale manually-set `availability`
 * can never disagree with the real count. */
export function availabilityForStock(stockCount: number): Availability {
  if (stockCount <= 0) return "out-of-stock";
  if (stockCount <= LOW_STOCK_THRESHOLD) return "limited";
  return "in-stock";
}

/** How many more of this book a shopper can add to their cart right now, given how many of it
 * are already sitting in their cart. `undefined` stockCount means stock isn't tracked for this
 * entry (legacy demo data) — unlimited, same as before this field existed. */
export function remainingStock(stockCount: number | undefined, alreadyInCart: number): number {
  if (stockCount === undefined) return Infinity;
  return Math.max(0, stockCount - alreadyInCart);
}
