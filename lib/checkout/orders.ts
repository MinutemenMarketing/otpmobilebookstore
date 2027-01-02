import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import type { CloverSession } from "./clover";
import type { PaymentMode } from "./config";
import type { Contact } from "./contact";
import { query, transaction } from "./db";
import { needsAddress, type FulfillmentMethod } from "./fulfillment";
import type { LineIssue, PricedLine } from "./pricing";
import type { OrderTotals } from "./totals";
import type { PaymentNotice } from "./webhook";

/**
 * pending       Stock is held and the shopper can pay on Clover's page
 * paid          Clover's signed notice says the exact total was paid
 * needs_review  A person has to look; `review_reason` says why. `paid_at` is set if Clover took money
 * expired       The payment page ran out unpaid and the stock went back
 * canceled      The shopper started over with a different cart, and the stock moved to the new order
 * failed        Clover never gave us a payment page
 */
export type OrderStatus = "pending" | "paid" | "canceled" | "expired" | "failed" | "needs_review";

export interface Order {
  id: string;
  mode: PaymentMode;
  reference: string;
  status: OrderStatus;
  subtotal_cents: number;
  shipping_cents: number | null;
  tax_cents: number | null;
  total_cents: number | null;
  customer_name: string | null;
  customer_email: string | null;
  shipping_address: { line1: string; line2: string | null; city: string; state: string; postal_code: string } | null;
  fulfillment_id: string | null;
  fulfillment_label: string | null;
  /** Identifies the exact cart, address and total, so one order id can't be reused for another. */
  fingerprint: string | null;
  clover_payment_id: string | null;
  checkout_url: string | null;
  /** Clover turned a card down at least once. After five it closes the page. */
  declined_at: Date | null;
  /** The shopper landed on our success page. A hint, never proof: anyone can open that page. */
  returned_at: Date | null;
  paid_at: Date | null;
  /** Clover's payment page has at least two minutes left. */
  payable: boolean;
}

export interface NewOrder {
  id: string;
  lines: PricedLine[];
  totals: OrderTotals;
  contact: Contact;
  method: FulfillmentMethod;
  fingerprint: string;
  shopperKey: string;
}

export class StockError extends Error {
  constructor(readonly issues: LineIssue[]) {
    super("Not enough stock");
  }
}

const bySku = <T extends { sku: string }>(rows: T[]) => [...rows].sort((a, b) => (a.sku < b.sku ? -1 : 1));

function newReference(): string {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTVWXYZ"; // no 0/O, 1/I/L or U
  return `OTP-${Array.from(randomBytes(8), (b) => alphabet[b % alphabet.length]).join("")}`;
}

/**
 * Takes one line's units out of stock. The WHERE clause and the subtraction are a single
 * statement, so Postgres makes a second buyer wait for the first and then re-check the count.
 * That is what stops two people buying the last copy.
 */
async function takeStock(client: PoolClient, mode: PaymentMode, sku: string, quantity: number): Promise<boolean> {
  const { rowCount } = await client.query(
    `UPDATE inventory SET available = available - $3, updated_at = now()
     WHERE mode = $1 AND sku = $2 AND available >= $3`,
    [mode, sku, quantity],
  );
  return rowCount === 1;
}

async function itemsOf(client: PoolClient, orderId: string) {
  const { rows } = await client.query("SELECT sku, quantity FROM order_items WHERE order_id = $1", [orderId]);
  return bySku(rows as Array<{ sku: string; quantity: number }>);
}

/**
 * Ends an unpaid order and puts its stock back. Only a pending order can be closed, so repeat calls do
 * nothing. An order whose shopper says they paid is never closed this way.
 */
async function closeUnpaid(
  client: PoolClient, orderId: string, status: "expired" | "canceled" | "failed", { overdueOnly = false } = {},
): Promise<boolean> {
  const { rows } = await client.query(
    `UPDATE orders SET status = $2, released_at = now()
     WHERE id = $1 AND status = 'pending' AND returned_at IS NULL AND (NOT $3 OR expires_at <= now()) RETURNING mode`,
    [orderId, status, overdueOnly],
  );
  if (rows.length === 0) return false;
  for (const item of await itemsOf(client, orderId)) {
    await client.query(
      "UPDATE inventory SET available = available + $3, updated_at = now() WHERE mode = $1 AND sku = $2",
      [rows[0].mode, item.sku, item.quantity],
    );
  }
  return true;
}

/** How long an order may wait for Clover to give us a payment page. */
const SETUP_WINDOW = "2 minutes";
/** Time for a last-second payment's notice to reach us after Clover's page closes. */
const NOTICE_GRACE = "10 minutes";

/**
 * Records the order and holds its stock, or does neither. Returns null if this order id already exists,
 * which is what stops a double click or a resent request from making a second order.
 *
 * `replaces` is the same shopper's earlier unpaid order. Its stock moves to the new one, so a shopper who
 * goes back to change something isn't told their own copy sold out.
 */
export async function openOrder(mode: PaymentMode, order: NewOrder, replaces: string | null): Promise<string | null> {
  const { id, lines, totals, contact, method } = order;
  return transaction(async (client) => {
    const { rows: opened } = await client.query(
      `INSERT INTO orders (id, mode, reference, status, subtotal_cents, shipping_cents, tax_cents, total_cents,
         customer_name, customer_email, shipping_address, fulfillment_id, fulfillment_label, fingerprint, shopper_key,
         fulfillment_kind, shipping_service, parcel, expires_at)
       VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, now() + interval '${SETUP_WINDOW}')
       ON CONFLICT (id) DO NOTHING RETURNING reference`,
      [id, mode, newReference(), totals.subtotalCents, totals.shippingCents, totals.taxCents, totals.totalCents,
        `${contact.firstName} ${contact.lastName}`, contact.email,
        needsAddress(method)
          ? JSON.stringify({
              line1: contact.address1, line2: contact.address2 || null, city: contact.city, state: contact.state,
              postal_code: contact.zip, country: "US",
            })
          : null,
        method.id, method.label, order.fingerprint, order.shopperKey, method.kind,
        method.kind === "shipping" ? method.service : null, method.kind === "shipping" ? JSON.stringify(method.parcel) : null],
    );
    if (opened.length === 0) return null;
    if (replaces) await closeUnpaid(client, replaces, "canceled");

    const issues: LineIssue[] = [];
    // A fixed order means two overlapping carts can't deadlock each other.
    for (const line of bySku(lines)) {
      // First sale of a title seeds its count from the catalog. A later, higher catalog count is
      // a restock and adds the difference. A lower one is ignored, because an older deployment
      // that is still reachable would otherwise undo a restock.
      await client.query(
        `INSERT INTO inventory (mode, sku, received, available) VALUES ($1, $2, $3, $3)
         ON CONFLICT (mode, sku) DO UPDATE
           SET available = inventory.available + EXCLUDED.received - inventory.received,
               received = EXCLUDED.received, updated_at = now()
           WHERE EXCLUDED.received > inventory.received`,
        [mode, line.sku, line.received],
      );
      if (!(await takeStock(client, mode, line.sku, line.quantity))) {
        const { rows } = await client.query("SELECT available FROM inventory WHERE mode = $1 AND sku = $2", [mode, line.sku]);
        issues.push({ lineId: line.lineId, kind: "insufficient", available: rows[0].available });
      }
    }
    if (issues.length > 0) throw new StockError(issues); // undoes everything above

    for (const l of lines) {
      await client.query(
        `INSERT INTO order_items (order_id, sku, title, variant, unit_price_cents, quantity)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, l.sku, l.title, l.variant, l.unitPriceCents, l.quantity],
      );
    }
    return opened[0].reference as string;
  });
}

/** One order has one Clover session for life, so a payment can only ever belong to one order. */
export async function attachSession(orderId: string, session: CloverSession): Promise<void> {
  const rows = await query(
    `UPDATE orders SET clover_session_id = $2, checkout_url = $3, session_expires_at = $4,
       expires_at = $4::timestamptz + interval '${NOTICE_GRACE}'
     WHERE id = $1 AND status = 'pending' AND clover_session_id IS NULL RETURNING id`,
    [orderId, session.id, session.url, session.expiresAt],
  );
  if (rows.length === 0) throw new Error(`order ${orderId} closed before its payment page was ready`);
}

/** For an order whose shopper was never given a payment page. */
export const failOrder = (orderId: string) => transaction((client) => closeUnpaid(client, orderId, "failed"));

/** Orders one shopper started in the last hour. Each one holds stock until it's paid or runs out. */
export async function recentOrders(shopperKey: string): Promise<number> {
  const [row] = await query<{ n: number }>(
    "SELECT count(*)::int AS n FROM orders WHERE shopper_key = $1 AND created_at > now() - interval '1 hour'",
    [shopperKey],
  );
  return row.n;
}

/** Remembers that the shopper came back through the success page, so their stock isn't resold unchecked. */
export async function noteReturn(orderId: string): Promise<void> {
  await query("UPDATE orders SET returned_at = COALESCE(returned_at, now()) WHERE id = $1 AND status = 'pending'", [orderId]);
}

/**
 * Closes orders whose time ran out and returns how many. Normally the stock goes back on sale. If the
 * shopper reached the success page but Clover never confirmed, the stock stays held and a person checks
 * Clover's dashboard. Orders without a fingerprint predate Clover and are left alone.
 */
export async function settleOverdueOrders(mode: PaymentMode): Promise<number> {
  const overdue = "mode = $1 AND status = 'pending' AND fingerprint IS NOT NULL AND expires_at <= now()";
  const unconfirmed = await query<{ reference: string }>(
    `UPDATE orders SET status = 'needs_review', review_reason = 'the shopper came back from paying, but Clover sent no payment notice'
     WHERE ${overdue} AND returned_at IS NOT NULL RETURNING reference`,
    [mode],
  );
  for (const { reference } of unconfirmed) {
    console.error(`[checkout] order ${reference} needs review: no payment notice arrived. Look for it in Clover.`);
  }
  let settled = unconfirmed.length;
  for (const { id } of await query<{ id: string }>(`SELECT id FROM orders WHERE ${overdue} ORDER BY expires_at LIMIT 20`, [mode])) {
    if (await transaction((client) => closeUnpaid(client, id, "expired", { overdueOnly: true }))) settled++;
  }
  return settled;
}

/** Takes a closed order's stock back for a late payment: every line, or none. */
async function retakeStock(client: PoolClient, order: Order): Promise<boolean> {
  await client.query("SAVEPOINT retake");
  for (const item of await itemsOf(client, order.id)) {
    if (!(await takeStock(client, order.mode, item.sku, item.quantity))) {
      await client.query("ROLLBACK TO SAVEPOINT retake");
      return false;
    }
  }
  return true;
}

/**
 * Applies a notice whose signature has been checked. This is the only code that can mark an order paid.
 * Safe to repeat: the row lock and the recorded payment id make a second copy do nothing.
 *
 * Money that doesn't line up with the order becomes `needs_review`, so a person looks before it ships.
 * Returns null if no order belongs to the notice's session.
 */
export async function recordNotice(mode: PaymentMode, notice: PaymentNotice, merchantId: string): Promise<OrderStatus | null> {
  return transaction(async (client) => {
    const { rows } = await client.query("SELECT * FROM orders WHERE clover_session_id = $1 AND mode = $2 FOR UPDATE", [notice.sessionId, mode]);
    const order = rows[0] as Order | undefined;
    if (!order) return null;

    if (!notice.approved) {
      await client.query("UPDATE orders SET declined_at = now() WHERE id = $1", [order.id]);
      return order.status; // the shopper can still try another card on the same page
    }

    if (order.paid_at) {
      if (order.clover_payment_id === notice.paymentId) return order.status;
      console.error(`[checkout] order ${order.reference} was paid twice`);
      await client.query(
        "UPDATE orders SET status = 'needs_review', review_reason = concat_ws('; ', review_reason, $2::text) WHERE id = $1",
        [order.id, `Clover reported a second payment, ${notice.paymentId}`],
      );
      return "needs_review";
    }

    const reasons: string[] = [];
    if (notice.amountCents === null) reasons.push("the paid amount couldn't be read from Clover's notice");
    else if (notice.amountCents !== order.total_cents) reasons.push(`Clover took ${notice.amountCents} cents, the order total is ${order.total_cents}`);
    if (notice.merchantId !== merchantId) reasons.push("Clover's notice names a different merchant");
    const closed = order.status !== "pending" && order.status !== "needs_review";
    const held = !closed || (await retakeStock(client, order));
    if (!held) reasons.push("paid late, after a book in it had sold to someone else");
    if (order.status === "canceled") reasons.push("the shopper had started another order, check they didn't pay twice");

    const status: OrderStatus = reasons.length > 0 ? "needs_review" : "paid";
    if (reasons.length > 0) console.error(`[checkout] order ${order.reference} was paid but needs review: ${reasons.join("; ")}`);
    await client.query(
      `UPDATE orders SET status = $2, clover_payment_id = $3, paid_at = now(), review_reason = $4,
         released_at = CASE WHEN $5 THEN NULL ELSE released_at END
       WHERE id = $1`,
      [order.id, status, notice.paymentId, reasons.join("; ") || null, held],
    );
    return status;
  });
}

export async function getOrder(orderId: string): Promise<Order | null> {
  const [order] = await query<Order>(
    `SELECT *, status = 'pending' AND COALESCE(session_expires_at > now() + interval '2 minutes', false) AS payable
     FROM orders WHERE id = $1`,
    [orderId],
  );
  return order ?? null;
}

export interface OrderItem {
  sku: string;
  title: string;
  variant: string | null;
  unit_price_cents: number;
  quantity: number;
}

export async function getOrderItems(orderId: string): Promise<OrderItem[]> {
  return query<OrderItem>("SELECT sku, title, variant, unit_price_cents, quantity FROM order_items WHERE order_id = $1 ORDER BY title", [orderId]);
}

export async function readInventory(mode: PaymentMode): Promise<Map<string, { received: number; available: number }>> {
  const rows = await query<{ sku: string; received: number; available: number }>(
    "SELECT sku, received, available FROM inventory WHERE mode = $1",
    [mode],
  );
  return new Map(rows.map((r) => [r.sku, r]));
}
