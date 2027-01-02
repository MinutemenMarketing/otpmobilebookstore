"use client";

import Image from "next/image";
import Link from "next/link";
import type { Book } from "@/lib/types";
import { useCart } from "@/lib/cart-context";
import { formatCents } from "@/lib/money";
import { remainingStock } from "@/lib/stock";
import { AddToCartButton } from "./AddToCartButton";
import { BookCoverPlaceholder } from "./BookCoverPlaceholder";

// Books without a verified cover are never published (see CATALOG_REVIEW.md), so this is a
// type-safety fallback only — it should never actually render in the cart drawer.
const PLACEHOLDER_CART_IMAGE = { src: "/icon.png", width: 512, height: 512, alt: "" };

export function ProductCard({ book }: { book: Book }) {
  const { addLine, lines } = useCart();
  const defaultFormat = book.formats[0];
  const href = `/product/${book.slug}`;
  const lineId = `book:${book.slug}:${defaultFormat.id}`;
  const alreadyInCart = lines.find((l) => l.lineId === lineId)?.quantity ?? 0;
  const outOfStock =
    book.availability === "out-of-stock" || remainingStock(book.stockCount, alreadyInCart) <= 0;

  return (
    <article className="group flex flex-col border border-line bg-cream-high transition-colors hover:border-ink">
      <Link href={href} className="relative block aspect-[3/4] overflow-hidden bg-cream">
        {book.cover ? (
          <Image
            src={book.cover.src}
            alt={book.cover.alt}
            fill
            sizes="(min-width: 1024px) 23vw, (min-width: 640px) 45vw, 90vw"
            className="object-contain p-4 transition-transform duration-[var(--dur)] group-hover:scale-[1.02]"
          />
        ) : (
          <BookCoverPlaceholder title={book.title} author={book.author} className="absolute inset-0 border-0" />
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap gap-1.5">
          {book.genres.map((g) => (
            <span
              key={g}
              className="border border-line px-1.5 py-0.5 font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft"
            >
              {g}
            </span>
          ))}
        </div>
        <Link href={href} className="font-display text-base font-bold leading-snug text-ink hover:text-burnt-orange">
          {book.title}
        </Link>
        <p className="font-body text-sm text-ink-soft">{book.author}</p>
        <p className="line-clamp-2 font-body text-sm text-ink-soft">{book.synopsis}</p>
        {book.availability === "limited" && (
          <span className="font-body text-xs font-semibold text-tomato-red">
            Only {book.stockCount ?? "a few"} left
          </span>
        )}

        <div className="mt-auto flex flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col">
            <span className="tabular font-display text-lg font-bold text-ink">
              {formatCents(defaultFormat.priceCents)}
            </span>
            <span className="font-body text-xs text-ink-soft">{defaultFormat.label}</span>
          </div>
          <AddToCartButton
            disabled={outOfStock}
            onAdd={() =>
              addLine({
                lineId: `book:${book.slug}:${defaultFormat.id}`,
                productKind: "book",
                productSlug: book.slug,
                title: book.title,
                variantLabel: defaultFormat.label,
                unitPriceCents: defaultFormat.priceCents,
                quantity: 1,
                image: book.cover ?? PLACEHOLDER_CART_IMAGE,
                href,
              })
            }
          >
            {outOfStock ? "Sold out" : "Add"}
          </AddToCartButton>
        </div>
      </div>
    </article>
  );
}
