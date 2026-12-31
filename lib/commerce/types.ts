import type { ApparelProduct, Book } from "../types";

/**
 * Read side of the shop. Pages only ever talk to the active `CommerceProvider` (see `./index.ts`),
 * never to `lib/catalog.ts` directly. Taking payment lives in `lib/checkout`, server-side only.
 */
export interface CommerceProvider {
  listBooks(): Promise<Book[]>;
  /** For pages built on every visit: stock can be a minute old. Works only inside Next. */
  listBooksCached(): Promise<Book[]>;
  getBook(slug: string): Promise<Book | null>;
  listGenres(): Promise<string[]>;
  getApparel(slug: string): Promise<ApparelProduct | null>;
}
