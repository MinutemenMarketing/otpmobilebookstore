import type { ApparelProduct, Book } from "./types";
import booksData from "../data/books.json";

/**
 * Single structured source of truth for the catalog. No page or component reads catalog data
 * directly — everything goes through `lib/commerce` (see `lib/commerce/types.ts`).
 *
 * Book entries live in `data/books.json` so the catalog agent (`catalog-agent/`) can make
 * small, reviewable, deterministic edits to them without rewriting TypeScript. Every automated
 * change is also recorded in `data/catalog-changes.jsonl` so it can be traced and reversed.
 *
 * `status: "review"` marks a book with real bibliographic data but no confirmed retail price or
 * stock — never shown on the storefront. See CATALOG_REVIEW.md for how entries were sourced.
 *
 * Never add a field that was not supplied by the client, verified against a real source, or
 * explicitly marked as a sample.
 */

export const books: Book[] = booksData as Book[];

export const apparel: ApparelProduct[] = [
  {
    kind: "apparel",
    id: "apparel-off-the-page-tee",
    slug: "off-the-page-tee",
    name: "Off the Page Tee",
    description:
      "A black short-sleeve tee carrying the Off the Page mark two ways: the road-and-pages logo printed small on the left chest, and the full trailer illustration printed large across the back.",
    priceCents: 2800,
    images: {
      front: {
        src: "/images/tee-front-1408.webp",
        width: 704,
        height: 982,
        alt: "Off the Page tee, front — small road-and-pages logo on the left chest of a black tee",
      },
      back: {
        src: "/images/tee-back-1408.webp",
        width: 708,
        height: 982,
        alt: "Off the Page tee, back — full trailer illustration with checkerboard details across a black tee",
      },
    },
    variants: [
      { id: "s", size: "S", inStock: true },
      { id: "m", size: "M", inStock: true },
      { id: "l", size: "L", inStock: true },
      { id: "xl", size: "XL", inStock: true },
      { id: "xxl", size: "XXL", inStock: true },
    ],
    availability: "in-stock",
    demoPricing: true,
  },
];

/** Published books only — this is what the storefront, search, filters, and sitemap read. */
export function getAllBooks(): Book[] {
  return books.filter((b) => b.status === "published");
}

/** Every book regardless of status, for internal/admin use only — never import this into a
 * client component or a route that's reachable without going through `getAllBooks`. */
export function getAllBooksIncludingReview(): Book[] {
  return books;
}

export function getBookBySlug(slug: string): Book | undefined {
  return getAllBooks().find((b) => b.slug === slug);
}

export function getTee(): ApparelProduct {
  return apparel[0];
}

export function getAllGenres(): string[] {
  const set = new Set<string>();
  for (const b of getAllBooks()) for (const g of b.genres) set.add(g);
  return Array.from(set).sort();
}
