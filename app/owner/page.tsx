import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { OrderForm } from "@/components/Owner/OrderForm";
import { OwnerShell, OwnerSignIn } from "@/components/Owner/OwnerShell";
import { paymentMode } from "@/lib/checkout/config";
import { formatCents } from "@/lib/money";
import { isOwner, ownerCode } from "@/lib/owner/access";
import { listOwnerOrders, toShip, type OwnerOrder } from "@/lib/owner/orders";

export const metadata: Metadata = { title: "Orders", robots: { index: false, follow: false } };

const SERVICE = { "media-mail": "Media Mail", "ground-advantage": "Ground Advantage" };
const PACKAGE = { box: "boxes", mailer: "mailers" };
const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" });

/** Pirate Ship takes one service and one package type per spreadsheet, so each pair gets its own file. */
function downloads(orders: OwnerOrder[]) {
  const groups = new Map<string, { href: string; label: string; count: number }>();
  for (const { shipping_service, parcel } of orders.filter(toShip)) {
    if (!shipping_service || !parcel) continue;
    const href = `/owner/orders.csv?service=${shipping_service}&package=${parcel.packageKind}`;
    const group = groups.get(href) ?? { href, label: `${SERVICE[shipping_service]}, ${PACKAGE[parcel.packageKind]}`, count: 0 };
    groups.set(href, { ...group, count: group.count + 1 });
  }
  return [...groups.values()];
}

function OrderCard({ order }: { order: OwnerOrder }) {
  const { shipping_address: address, parcel } = order;
  const kind = order.fulfillment_kind ?? (address ? "shipping" : "pickup");
  return (
    <li className="border border-line bg-cream-high p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="tabular font-display text-lg font-bold text-ink">{order.reference}</h3>
        <p className="font-body text-sm text-ink-soft">{order.paid_at ? `Paid ${when.format(order.paid_at)}` : "Not confirmed as paid"}</p>
      </div>
      {order.status === "needs_review" && (
        <p className="mt-3 border border-tomato-red px-3 py-2 font-body text-sm font-semibold text-tomato-red">
          Don&apos;t ship this yet. Check it in Clover first: {order.review_reason}.
        </p>
      )}
      <div className="mt-4 grid gap-5 font-body text-sm text-ink sm:grid-cols-2">
        <div>
          <p className="font-semibold">{order.customer_name}</p>
          {address && <p>{address.line1}{address.line2 && <><br />{address.line2}</>}<br />{address.city}, {address.state} {address.postal_code}</p>}
          <p className="break-words text-ink-soft">{order.customer_email}</p>
        </div>
        <ul>
          {order.items.map((item) => (
            <li key={item.sku}>{item.quantity} x {item.title}{item.variant && <span className="text-ink-soft"> ({item.variant})</span>}</li>
          ))}
        </ul>
      </div>
      <dl className="tabular mt-4 flex flex-wrap gap-x-6 gap-y-1 font-body text-sm text-ink-soft">
        <div className="flex gap-1.5"><dt>{order.fulfillment_label ?? "Shipping"}</dt><dd>{formatCents(order.shipping_cents ?? 0)}</dd></div>
        <div className="flex gap-1.5"><dt>Tax</dt><dd>{formatCents(order.tax_cents ?? 0)}</dd></div>
        <div className="flex gap-1.5"><dt>Total</dt><dd className="font-semibold text-ink">{formatCents(order.total_cents ?? 0)}</dd></div>
        {parcel && (
          <div className="flex gap-1.5">
            <dt>Parcel</dt>
            <dd>{parcel.packageName}, about {parcel.weightOz} oz, {parcel.lengthIn} x {parcel.widthIn} x {parcel.heightIn} in</dd>
          </div>
        )}
      </dl>
      {order.status === "paid" && (
        <OrderForm
          reference={order.reference}
          kind={kind}
          status={order.fulfillment_status}
          tracking={order.tracking_number ?? ""}
          packedOz={order.packed_oz ? `${Number(order.packed_oz)} oz` : ""}
        />
      )}
    </li>
  );
}

export default async function OwnerPage({ searchParams }: { searchParams: Promise<{ wrong?: string; wait?: string }> }) {
  await connection(); // settings are read per request, not baked in at build time
  const mode = paymentMode();
  if (!ownerCode() || !mode) notFound();
  if (!(await isOwner())) {
    const { wrong, wait } = await searchParams;
    return <OwnerSignIn error={wait ? "wait" : wrong ? "wrong" : null} />;
  }

  const orders = await listOwnerOrders(mode);
  const done = orders.filter((o) => o.status === "paid" && o.fulfillment_status === "done");
  const open = orders.filter((o) => !done.includes(o));
  const files = downloads(open);
  return (
    <OwnerShell page="orders" title="Orders">
      {files.length > 0 && (
        <section aria-labelledby="labels" className="mt-6 border border-line bg-cream-high p-5">
          <h2 id="labels" className="font-display text-lg font-bold text-ink">Buy labels in Pirate Ship</h2>
          <p className="mt-1 max-w-[62ch] font-body text-sm text-ink-soft">
            Save each packed weight first. Then download a file, drop it into Pirate Ship, and set its weight and size columns to
            &quot;Override&quot;. Don&apos;t open the file in Excel, which cuts the first 0 off some ZIP codes.
          </p>
          <ul className="mt-3 flex flex-wrap gap-3">
            {files.map(({ href, label, count }) => (
              <li key={href}>
                <a href={href} download className="inline-flex min-h-11 items-center border border-ink px-4 py-2 font-body text-sm font-semibold text-ink transition-colors hover:bg-ink hover:text-cream">
                  {label} ({count})
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="open-orders" className="mt-8">
        <h2 id="open-orders" className="font-display text-xl font-bold text-ink">To do</h2>
        {open.length > 0
          ? <ul className="mt-3 flex flex-col gap-4">{open.map((order) => <OrderCard key={order.reference} order={order} />)}</ul>
          : <p className="mt-2 font-body text-sm text-ink-soft">No orders are waiting.</p>}
      </section>
      {done.length > 0 && (
        <section aria-labelledby="done-orders" className="mt-10">
          <h2 id="done-orders" className="font-display text-xl font-bold text-ink">Finished</h2>
          <ul className="mt-3 flex flex-col gap-4">{done.map((order) => <OrderCard key={order.reference} order={order} />)}</ul>
        </section>
      )}
    </OwnerShell>
  );
}
