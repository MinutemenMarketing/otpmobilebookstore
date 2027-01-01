import { randomInt } from "node:crypto";
import { connection } from "next/server";
import { commerce } from "@/lib/commerce";
import { FeaturedBook } from "@/components/FeaturedBook";
import { ShopCatalog } from "@/components/ShopCatalog";
import { RouteLine } from "@/components/RouteLine";

export default async function ShopPage() {
  await connection(); // built for each visit, so every visit gets its own shuffle
  const [books, genres] = await Promise.all([commerce.listBooksCached(), commerce.listGenres()]);
  const seed = randomInt(2 ** 32);

  return (
    <div className="mx-auto max-w-[1280px] px-4 md:px-12">
      <section className="flex min-w-0 flex-col items-center gap-8 py-10 md:gap-10 md:py-12" data-reveal>
        <div className="flex min-w-0 flex-col items-center gap-5 text-center">
          <span className="font-body text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">
            Mobile bookstore
          </span>
          <h1 className="text-balance font-display text-[36px] font-extrabold leading-[1.05] text-ink sm:text-[48px] md:text-[64px]">
            Your next chapter starts here.
          </h1>
          <p className="max-w-[46ch] text-balance font-body text-base text-ink-soft md:text-lg">
            Off the Page brings a curated shelf of books on the road, built to roll up wherever
            readers are.
          </p>
          <a
            href="#catalog"
            className="mt-1 flex h-12 items-center bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange"
          >
            Shop books
          </a>
          <RouteLine width={40} />
        </div>

        <FeaturedBook books={books} seed={seed} />
      </section>

      <ShopCatalog books={books} genres={genres} seed={seed} />

      <div className="h-16" />
    </div>
  );
}
