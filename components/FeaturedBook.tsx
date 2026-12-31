"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";
import { keepVisitSeed, shuffleShelf } from "@/lib/shelf";
import type { Book } from "@/lib/types";

/** The hero's "Featured now" cover: the first book on this visit's shelf. */
export function FeaturedBook({ books, seed }: { books: Book[]; seed: number }) {
  const { featured } = useMemo(() => shuffleShelf(books, keepVisitSeed(seed)), [books, seed]);
  if (!featured?.cover) return null;

  return (
    <Link
      href={`/product/${featured.slug}`}
      className="group relative flex min-w-0 items-center justify-center border border-line bg-cream-high p-6 pt-11 sm:pt-6 md:col-span-5 md:p-10"
    >
      <span className="absolute left-4 top-4 font-body text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
        Featured now
      </span>
      <Image
        src={featured.cover.src}
        alt={featured.cover.alt}
        width={featured.cover.width}
        height={featured.cover.height}
        sizes="(min-width: 768px) 320px, 70vw"
        priority
        fetchPriority="high"
        className="h-auto w-[200px] object-contain shadow-[0_18px_36px_-18px_rgba(23,19,15,0.45)] transition-transform duration-[var(--dur)] group-hover:-translate-y-1 sm:w-[240px]"
      />
    </Link>
  );
}
