import type { Metadata } from "next";
import Link from "next/link";
import { CheckIcon } from "@/components/icons";
import { ClearCart } from "@/components/Checkout/ClearCart";
import { RouteLine } from "@/components/RouteLine";
import { getCheckoutConfig } from "@/lib/checkout/config";
import { getOrder, getOrderItems, type Order } from "@/lib/checkout/orders";
import { settleSession, stripeClient } from "@/lib/checkout/stripe";
import { formatCents } from "@/lib/money";

export const metadata: Metadata = {
  title: "Order",
  robots: { index: false, follow: false },
};

/** Asks Stripe directly, so the page is right even if it loads before the webhook arrives. */
async function loadOrder(sessionId: string): Promise<Order | null> {
  const config = getCheckoutConfig();
  if (!config || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return null;
  try {
    const session = await stripeClient(config).checkout.sessions.retrieve(sessionId);
    await settleSession(session);
    return session.client_reference_id ? await getOrder(session.client_reference_id) : null;
  } catch (err) {
    console.error("[checkout] could not load order", err);
    return null;
  }
}

export default async function SuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { session_id } = await searchParams;
  const order = typeof session_id === "string" ? await loadOrder(session_id) : null;
  const received = order?.status === "paid" || order?.status === "needs_review";
  const items = order && received ? await getOrderItems(order.id) : [];

  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center gap-6 px-4 py-16 text-center">
      {order && received ? (
        <>
          <ClearCart reference={order.reference} />
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-teal text-cream">
            <CheckIcon className="h-7 w-7" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-ink">
              {order.status === "paid" ? "Thanks, your order is in." : "We have your payment."}
            </h1>
            <p className="mx-auto mt-2 max-w-[48ch] font-body text-sm text-ink-soft">
              {order.status === "paid"
                ? "Your payment went through. Keep the order number below."
                : "We need to check one detail of this order before it ships. Keep the order number below."}
            </p>
          </div>
          <RouteLine width={48} />
          <ul className="w-full max-w-[320px] border-b border-line pb-3 text-left font-body text-sm text-ink">
            {items.map((item) => (
              <li key={`${item.title}-${item.variant}`} className="flex justify-between gap-4 py-1.5">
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
            <dt>Shipping</dt>
            <dd className="tabular text-right">{formatCents(order.shipping_cents ?? 0)}</dd>
            <dt>Tax</dt>
            <dd className="tabular text-right">{formatCents(order.tax_cents ?? 0)}</dd>
            <dt className="font-semibold text-ink">Total paid</dt>
            <dd className="tabular text-right font-semibold text-ink">{formatCents(order.total_cents ?? 0)}</dd>
          </dl>
        </>
      ) : (
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">We can&apos;t confirm this payment yet.</h1>
          <p className="mx-auto mt-2 max-w-[48ch] font-body text-sm text-ink-soft">
            If you just paid, wait a moment and refresh this page before trying again.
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
