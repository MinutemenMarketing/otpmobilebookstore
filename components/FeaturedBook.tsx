"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { keepVisitSeed, shuffleShelf } from "@/lib/shelf";
import type { Book } from "@/lib/types";
import { PauseIcon, PlayIcon } from "./icons";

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
  const [paused, setPaused] = useState(false);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const still = useSyncExternalStore(onMotionChange, prefersStill, () => true);
  const panel = useRef<HTMLDivElement>(null);
  const nextCover = useRef<HTMLImageElement>(null);

  const rotates = !still && featured.length > 1;
  const running = rotates && !paused && !pointed && !focused;

  useEffect(() => {
    lastTurn = turn;
    if (!running) return;
    const timer = setInterval(() => {
      const unseen = document.hidden || panel.current!.getBoundingClientRect().bottom < 0;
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
    <div
      ref={panel}
      role="group"
      aria-roledescription="carousel"
      aria-label="Featured books"
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      className="relative w-full max-w-[420px] border border-line bg-cream-high"
    >
      <Link
        href={`/product/${at(turn).slug}`}
        onFocus={(e) => setFocused(e.currentTarget.matches(":focus-visible"))}
        onBlur={() => setFocused(false)}
        className="group flex flex-col items-center gap-5 p-6"
      >
        <span className="font-body text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
          Featured now
        </span>
        {/* A fixed box, so covers of different shapes never move the page. */}
        <span className="relative block aspect-[2/3] w-[200px]">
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
                  sizes="200px"
                  loading="eager"
                  fetchPriority={n === 0 ? "high" : undefined}
                  style={{ width: `${Math.min(1, (cover.width / cover.height) * 1.5) * 100}%` }}
                  className="h-auto shadow-[0_18px_36px_-18px_rgba(23,19,15,0.45)] transition-transform duration-[var(--dur)] group-hover:-translate-y-1"
                />
              </span>
            );
          })}
        </span>
      </Link>
      {rotates && (
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          aria-label={paused ? "Keep changing featured books" : "Stop changing featured books"}
          className="absolute bottom-0 right-0 flex h-11 w-11 items-center justify-center text-ink-soft transition-colors hover:text-ink"
        >
          {paused ? <PlayIcon className="h-4 w-4" /> : <PauseIcon className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
