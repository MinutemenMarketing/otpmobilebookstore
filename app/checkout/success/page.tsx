import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AwaitConfirmation } from "@/components/Checkout/AwaitConfirmation";
import { ClearCart } from "@/components/Checkout/ClearCart";
import { CheckIcon } from "@/components/icons";
import { RouteLine } from "@/components/RouteLine";
import { getOrderItems, noteReturn, type Order } from "@/lib/checkout/orders";
import { currentOrder, paymentState } from "@/lib/checkout/shopper";
import { formatCents } from "@/lib/money";

export const metadata: Metadata = {
  title: "Order",
  robots: { index: false, follow: false },
};

/**
 * Clover's Success URL. Anyone can open this page, so being here never marks an order paid. It shows a
 * receipt only once Clover's signed notice has (see app/api/clover/webhook).
 */
async function loadOrder(): Promise<Order | null> {
  try {
    const order = await currentOrder();
    if (order?.status !== "pending") return order;
    await noteReturn(order.id);
    return await currentOrder();
  } catch (err) {
    console.error("[checkout] could not load order", err);
    return null;
  }
}

/** What the receipt says at the top. A paid order only becomes `canceled` after a refund (see README). */
function receiptMessage(status: Order["status"]): [title: string, text: string] {
  if (status === "paid") return ["Thanks, your order is in.", "Your payment went through. Keep the order number below."];
  if (status === "canceled") return ["This order was refunded.", "Nothing will ship. Your bank decides when the money shows up."];
  return ["We have your payment.", "We need to check one detail of this order before it ships. Keep the order number below."];
}

export default async function SuccessPage() {
  await connection(); // the order comes from a cookie, so there is nothing to render at build time
  const order = await loadOrder();
  const state = order && paymentState(order);
  const received = state === "paid";
  const items = order && received ? await getOrderItems(order.id) : [];
  const [title, text] = order ? receiptMessage(order.status) : [];

  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center gap-6 px-4 py-16 text-center">
      {order && received ? (
        <>
          <ClearCart reference={order.reference} />
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-teal text-cream">
            <CheckIcon className="h-7 w-7" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
            <p className="mx-auto mt-2 max-w-[48ch] font-body text-sm text-ink-soft">{text}</p>
          </div>
          <RouteLine width={48} />
          <ul className="w-full max-w-[320px] border-b border-line pb-3 text-left font-body text-sm text-ink">
            {items.map((item) => (
              <li key={item.sku} className="flex justify-between gap-4 py-1.5">
                <span>
                  {item.title}
                  <span className="block text-xs text-ink-soft">
                    {item.variant ? `${item.variant}, ` : ""}qty {item.quantity}
                  </span>
                </span>
                <span className="tabular">{formatCents(item.unit_price_cents * item.quantity)}</span>
              </li>
            ))}
          </ul>
          <dl className="grid w-full max-w-[320px] grid-cols-2 gap-y-1.5 text-left font-body text-sm text-ink-soft">
            <dt>Order</dt>
            <dd className="tabular text-right font-semibold text-ink">{order.reference}</dd>
            <dt>Subtotal</dt>
            <dd className="tabular text-right">{formatCents(order.subtotal_cents)}</dd>
            <dt>{order.fulfillment_label ?? "Shipping"}</dt>
            <dd className="tabular text-right">{formatCents(order.shipping_cents ?? 0)}</dd>
            <dt>Tax</dt>
            <dd className="tabular text-right">{formatCents(order.tax_cents ?? 0)}</dd>
            <dt className="font-semibold text-ink">Total paid</dt>
            <dd className="tabular text-right font-semibold text-ink">{formatCents(order.total_cents ?? 0)}</dd>
          </dl>
        </>
      ) : order && state === "confirming" ? (
        <AwaitConfirmation reference={order.reference} />
      ) : (
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">We can&apos;t find a paid order on this device.</h1>
          <p className="mx-auto mt-2 max-w-[48ch] font-body text-sm text-ink-soft">
            If you just paid, open this page in the browser you paid in. Please don&apos;t pay again.
          </p>
        </div>
      )}
      <Link
        href="/"
        className="inline-flex h-12 items-center bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange"
      >
        Continue shopping
      </Link>
    </div>
  );
}
