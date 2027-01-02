import type { PaymentMode } from "../checkout/config";
import { query } from "../checkout/db";
import type { OrderItem, OrderStatus } from "../checkout/orders";
import type { Parcel, UspsService } from "../checkout/shipping";

/** `ready` is for pickup orders waiting to be collected. `done` means shipped, picked up or delivered. */
export type FulfillmentStatus = "to_pack" | "ready" | "done";

export interface OwnerOrder {
  reference: string;
  status: OrderStatus;
  review_reason: string | null;
  paid_at: Date | null;
  subtotal_cents: number;
  shipping_cents: number | null;
  tax_cents: number | null;
  total_cents: number | null;
  customer_name: string | null;
  customer_email: string | null;
  shipping_address: { line1: string; line2: string | null; city: string; state: string; postal_code: string } | null;
  fulfillment_kind: "shipping" | "pickup" | "delivery" | null;
  fulfillment_label: string | null;
  shipping_service: UspsService | null;
  parcel: Parcel | null;
  /** What the store's scale said, once someone typed it in. */
  packed_oz: string | null;
  fulfillment_status: FulfillmentStatus;
  tracking_number: string | null;
  fulfilled_at: Date | null;
  items: OrderItem[];
}

/** Paid orders and ones that need a look. Unfinished work first, oldest at the top, then the latest finished ones. */
export async function listOwnerOrders(mode: PaymentMode): Promise<OwnerOrder[]> {
  const columns = `o.reference, o.status, o.review_reason, o.paid_at, o.subtotal_cents, o.shipping_cents, o.tax_cents, o.total_cents,
    o.customer_name, o.customer_email, o.shipping_address, o.fulfillment_kind, o.fulfillment_label, o.shipping_service, o.parcel,
    o.packed_oz, o.fulfillment_status, o.tracking_number, o.fulfilled_at,
    (SELECT COALESCE(json_agg(json_build_object('sku', i.sku, 'title', i.title, 'variant', i.variant,
       'unit_price_cents', i.unit_price_cents, 'quantity', i.quantity) ORDER BY i.title), '[]') FROM order_items i WHERE i.order_id = o.id) AS items`;
  const [open, done] = await Promise.all([
    query<OwnerOrder>(
      `SELECT ${columns} FROM orders o WHERE mode = $1 AND (status = 'needs_review' OR (status = 'paid' AND fulfillment_status <> 'done'))
       ORDER BY created_at LIMIT 500`, [mode]),
    query<OwnerOrder>(
      `SELECT ${columns} FROM orders o WHERE mode = $1 AND status = 'paid' AND fulfillment_status = 'done'
       ORDER BY fulfilled_at DESC LIMIT 50`, [mode]),
  ]);
  return [...open, ...done];
}

export interface FulfillmentUpdate {
  status: FulfillmentStatus;
  trackingNumber: string | null;
  packedOz: number | null;
}

/** False if the order isn't paid. A refunded or unpaid order can't be marked shipped. */
export async function updateFulfillment(mode: PaymentMode, reference: string, u: FulfillmentUpdate): Promise<boolean> {
  const rows = await query(
    `UPDATE orders SET fulfillment_status = $3, tracking_number = $4, packed_oz = $5,
       fulfilled_at = CASE WHEN $3 = 'done' THEN COALESCE(fulfilled_at, now()) END
     WHERE mode = $1 AND reference = $2 AND status = 'paid' RETURNING id`,
    [mode, reference, u.status, u.trackingNumber, u.packedOz],
  );
  return rows.length === 1;
}

export const toShip = (order: OwnerOrder) =>
  order.status === "paid" && order.fulfillment_kind === "shipping" && order.fulfillment_status === "to_pack" && order.parcel !== null;

/** Quotes every cell, and keeps a spreadsheet from running a name like "=HYPERLINK(...)" as a formula. */
function cell(value: string | number | null): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  const safe = typeof value === "string" && /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * A spreadsheet in the layout Pirate Ship documents: one column per part of the address, numbers without
 * units, and one package type per file.
 * https://support.pirateship.com/en/articles/2797613-how-do-i-upload-a-spreadsheet-with-different-weights-and-dimensions
 */
export function pirateShipCsv(orders: OwnerOrder[]): string {
  const header = ["Name", "Address", "Address Line 2", "City", "State", "Zipcode", "Country", "Email", "Order ID",
    "Weight (oz)", "Length (in)", "Width (in)", "Height (in)", "Items"];
  const rows = orders.filter(toShip).map((o) => [
    o.customer_name, o.shipping_address!.line1, o.shipping_address!.line2, o.shipping_address!.city, o.shipping_address!.state,
    o.shipping_address!.postal_code, "US", o.customer_email, o.reference,
    o.packed_oz === null ? o.parcel!.weightOz : Number(o.packed_oz), o.parcel!.lengthIn, o.parcel!.widthIn, o.parcel!.heightIn,
    o.items.map((i) => `${i.quantity} x ${i.title}${i.variant ? ` (${i.variant})` : ""}`).join("; "),
  ]);
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
