import Link from "next/link";

/** The short message shown when a shopper comes back from Clover without an order. */
export function CheckoutNotice({ title, children, retry }: { title: string; children: React.ReactNode; retry: string }) {
  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center gap-6 px-4 py-16 text-center">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
        <p className="mx-auto mt-2 max-w-[48ch] font-body text-sm text-ink-soft">{children}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href="/checkout"
          className="inline-flex h-12 items-center bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange"
        >
          {retry}
        </Link>
        <Link
          href="/"
          className="inline-flex h-12 items-center border border-ink px-6 font-body text-sm font-semibold text-ink transition-colors hover:bg-ink hover:text-cream"
        >
          Keep shopping
        </Link>
      </div>
    </div>
  );
}
