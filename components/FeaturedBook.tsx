"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { keepVisitSeed, shuffleShelf } from "@/lib/shelf";
import type { Book } from "@/lib/types";

const SHOW_FOR = 5_000;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function onMotionChange(notify: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}
const prefersStill = () => window.matchMedia(REDUCED_MOTION).matches;

/** Where the rotation got to, so coming back from a book's page doesn't start it over. */
let lastTurn = 0;

/**
 * The hero's "Featured now" cover. Every available book takes a turn before any comes round again. It
 * waits while someone points at it, touches it or tabs to it, and holds still for anyone who asked
 * their device for less motion.
 */
export function FeaturedBook({ books, seed }: { books: Book[]; seed: number }) {
  const { featured } = useMemo(() => shuffleShelf(books, keepVisitSeed(seed)), [books, seed]);
  const [turn, setTurn] = useState(() => lastTurn);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const still = useSyncExternalStore(onMotionChange, prefersStill, () => true);
  const card = useRef<HTMLAnchorElement>(null);
  const nextCover = useRef<HTMLImageElement>(null);

  const rotates = !still && featured.length > 1;
  const running = rotates && !pointed && !focused;

  useEffect(() => {
    lastTurn = turn;
    if (!running) return;
    const timer = setInterval(() => {
      const unseen = document.hidden || card.current!.getBoundingClientRect().bottom < 0;
      // A cover that is still loading gets another few seconds instead of fading in blank.
      if (!unseen && nextCover.current?.complete) setTurn(turn + 1);
    }, SHOW_FOR);
    return () => clearInterval(timer);
  }, [running, turn]);

  if (featured.length === 0) return null;
  const at = (n: number) => featured[n % featured.length];
  // The last cover fades out, this one fades in, and the next one loads unseen.
  const shown = rotates ? [turn - 1, turn, turn + 1].filter((n) => n >= 0) : [turn];

  return (
    <Link
      ref={card}
      href={`/product/${at(turn).slug}`}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={(e) => setFocused(e.currentTarget.matches(":focus-visible"))}
      onBlur={() => setFocused(false)}
      className="group relative flex min-w-0 items-center justify-center border border-line bg-cream-high p-6 pt-11 sm:pt-6 md:p-10"
    >
      <span className="absolute left-4 top-4 font-body text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
        Featured now
      </span>
      {/* A fixed box the size of a usual cover, so covers of other shapes never resize the card. */}
      <span className="relative block aspect-[2/3] w-[200px] min-w-0 sm:w-[240px]">
        {shown.map((n) => {
          const cover = at(n).cover!;
          return (
            <span
              key={n}
              aria-hidden={n !== turn}
              className={`absolute inset-0 flex items-center justify-center transition-opacity duration-700 ease-[var(--ease)] ${n === turn ? "opacity-100" : "opacity-0"}`}
            >
              <Image
                ref={n === turn + 1 ? nextCover : undefined}
                src={cover.src}
                alt={cover.alt}
                width={cover.width}
                height={cover.height}
                sizes="(min-width: 768px) 320px, 70vw"
                loading="eager"
                fetchPriority={n === 0 ? "high" : undefined}
                style={{ width: `${Math.min(1, (cover.width / cover.height) * 1.5) * 100}%` }}
                className="h-auto object-contain shadow-[0_18px_36px_-18px_rgba(23,19,15,0.45)] transition-transform duration-[var(--dur)] group-hover:-translate-y-1"
              />
            </span>
          );
        })}
      </span>
    </Link>
  );
}
