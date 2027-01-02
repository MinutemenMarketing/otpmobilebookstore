import Image from "next/image";
import type { FulfillmentMethod } from "@/lib/checkout/fulfillment";
import type { OrderTotals } from "@/lib/checkout/totals";
import type { CartLine } from "@/lib/types";
import { formatCents } from "@/lib/money";
import { RouteLine } from "../RouteLine";

export function OrderSummary({
  lines,
  subtotalCents,
  quote,
}: {
  lines: CartLine[];
  subtotalCents: number;
  /** Null while online checkout is closed, when there's no shipping price or tax to show. */
  quote: { totals: OrderTotals; method: FulfillmentMethod; taxKnown: boolean } | null;
}) {
  const final = quote?.taxKnown;
  const total = quote ? quote.totals.totalCents : subtotalCents;
  return (
    <div className="border border-line bg-cream-high p-5">
      <ul>
        {lines.map((line) => (
          <li key={line.lineId} className="flex gap-3 border-b border-line py-3 first:pt-0 last:border-b-0">
            <div className="relative h-16 w-11 shrink-0 overflow-hidden border border-line bg-cream">
              <Image src={line.image.src} alt="" fill sizes="44px" className="object-cover" />
            </div>
            <div className="flex flex-1 items-start justify-between gap-2">
              <div>
                <p className="font-body text-sm font-semibold text-ink">{line.title}</p>
                {line.variantLabel && <p className="font-body text-xs text-ink-soft">{line.variantLabel}</p>}
                <p className="tabular font-body text-xs text-ink-soft">Qty {line.quantity}</p>
              </div>
              <span className="tabular font-body text-sm font-semibold text-ink">
                {formatCents(line.unitPriceCents * line.quantity)}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-col gap-1.5 border-t border-line pt-4">
        {quote && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 font-body text-sm text-ink-soft">
            <dt>Subtotal</dt>
            <dd className="tabular text-right">{formatCents(subtotalCents)}</dd>
            <dt>{quote.method.label}</dt>
            <dd className="tabular text-right">{formatCents(quote.totals.shippingCents)}</dd>
            <dt>Tax</dt>
            <dd className="tabular text-right">{final ? formatCents(quote.totals.taxCents) : "Choose your state below"}</dd>
          </dl>
        )}
        <RouteLine width={44} className="my-2" />
        <div className="flex items-baseline justify-between">
          <span className="font-body text-sm font-semibold uppercase tracking-wide text-ink">
            {final ? "Total" : quote ? "Total before tax" : "Before shipping & tax"}
          </span>
          <span className="tabular font-display text-2xl font-bold text-ink">{formatCents(total)}</span>
        </div>
      </div>
    </div>
  );
}
