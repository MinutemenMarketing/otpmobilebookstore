import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import type { PaymentMode } from "./config";
import type { Contact } from "./contact";
import { query, transaction } from "./db";
import type { LineIssue, PricedLine } from "./pricing";
import type { OrderTotals } from "./totals";

export type OrderStatus = "pending" | "paid" | "canceled" | "expired" | "failed" | "needs_review";

export interface Order {
  id: string;
  mode: PaymentMode;
  reference: string;
  status: OrderStatus;
  currency: string;
  subtotal_cents: number;
  shipping_cents: number | null;
  tax_cents: number | null;
  total_cents: number | null;
  clover_order_id: string | null;
  /** Identifies the exact cart, address and total, so one order id can't be reused for another. */
  fingerprint: string | null;
  /** The payment has had longer than any charge takes, so Clover's answer about it is final. */
  overdue: boolean;
}

export interface NewOrder {
  id: string;
  lines: PricedLine[];
  totals: OrderTotals;
  contact: Contact;
  fingerprint: string;
  shopperKey: string;
}

export interface PaymentDetails {
  cloverOrderId: string;
  chargeId: string | null;
  currency: string;
  totalCents: number;
  paidCents: number;
  /** Something about the card that a person should look at before shipping. */
  concern: string | null;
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

/** Longer than our longest wait for Clover, so a charge can't still be running when it ends. */
const PAYMENT_WINDOW = "3 minutes";

/**
 * Starts a payment: marks the order `pending` and holds its stock, or does neither. Stock is held only
 * while a card is being charged.
 *
 * Returns null when this order id is already being paid, is already paid, or was used for a different
 * cart. That is what stops a double click or a resent request from starting a second payment. An order
 * whose last card was declined is reopened, so a retry never creates a second order.
 */
export async function openOrder(mode: PaymentMode, order: NewOrder): Promise<Order | null> {
  const { id, lines, totals, contact } = order;
  return transaction(async (client) => {
    const { rows: opened } = await client.query(
      `INSERT INTO orders (id, mode, reference, status, subtotal_cents, shipping_cents, tax_cents, total_cents,
         customer_name, customer_email, shipping_address, fingerprint, shopper_key, payment_tries, expires_at)
       VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, now() + interval '${PAYMENT_WINDOW}')
       ON CONFLICT (id) DO UPDATE
         SET status = 'pending', released_at = NULL, payment_tries = orders.payment_tries + 1, expires_at = EXCLUDED.expires_at
         WHERE orders.status = 'failed' AND orders.mode = EXCLUDED.mode AND orders.fingerprint = EXCLUDED.fingerprint
       RETURNING *, false AS overdue`,
      [id, mode, newReference(), totals.subtotalCents, totals.shippingCents, totals.taxCents, totals.totalCents,
        contact.name, contact.email,
        JSON.stringify({
          line1: contact.address1, line2: contact.address2 || null, city: contact.city, state: contact.state,
          postal_code: contact.zip, country: "US",
        }),
        order.fingerprint, order.shopperKey],
    );
    if (opened.length === 0) return null;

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
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [id, l.sku, l.title, l.variant, l.unitPriceCents, l.quantity],
      );
    }
    return opened[0] as Order;
  });
}

export async function setCloverOrder(orderId: string, cloverOrderId: string | null): Promise<void> {
  await query("UPDATE orders SET clover_order_id = $2 WHERE id = $1", [orderId, cloverOrderId]);
}

/** Cards tried by one shopper in the last hour, across all their orders. */
export async function recentPaymentTries(shopperKey: string): Promise<number> {
  const [row] = await query<{ tries: number }>(
    `SELECT COALESCE(SUM(payment_tries), 0)::int AS tries FROM orders
     WHERE shopper_key = $1 AND created_at > now() - interval '1 hour'`,
    [shopperKey],
  );
  return row.tries;
}

/**
 * Ends a payment that took no money and puts the stock back. Only a pending order can be released, so
 * repeat calls do nothing. `overdueOnly` leaves an order alone if a new payment has started meanwhile.
 */
export async function releaseOrder(orderId: string, { overdueOnly = false } = {}): Promise<boolean> {
  return transaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE orders SET status = 'failed', released_at = now()
       WHERE id = $1 AND status = 'pending' AND (NOT $2 OR expires_at <= now()) RETURNING mode`,
      [orderId, overdueOnly],
    );
    if (rows.length === 0) return false;
    const items = await client.query("SELECT sku, quantity FROM order_items WHERE order_id = $1", [orderId]);
    for (const item of bySku(items.rows as Array<{ sku: string; quantity: number }>)) {
      await client.query(
        "UPDATE inventory SET available = available + $3, updated_at = now() WHERE mode = $1 AND sku = $2",
        [rows[0].mode, item.sku, item.quantity],
      );
    }
    return true;
  });
}

/**
 * Records a payment Clover has confirmed. The only path to a paid order, and safe to repeat: the row
 * lock and the status check make a second report of the same payment do nothing.
 *
 * Money that doesn't line up with the order, arrives after the stock was released, or comes from a
 * card that failed its checks becomes `needs_review`, so a person looks before anything ships.
 */
export async function recordPayment(orderId: string, payment: PaymentDetails): Promise<OrderStatus | null> {
  return transaction(async (client) => {
    const { rows } = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const order = rows[0] as Order | undefined;
    if (!order) return null;
    if (order.status === "paid" || order.status === "needs_review") return order.status;

    const reason =
      order.status !== "pending" ? `paid after the order was ${order.status}`
      : order.clover_order_id !== payment.cloverOrderId ? "paid under a different Clover order"
      : order.currency !== payment.currency || order.total_cents !== payment.totalCents || order.total_cents !== payment.paidCents
        ? `Clover took ${payment.paidCents} ${payment.currency} of ${payment.totalCents}`
      : payment.concern;
    const status: OrderStatus = reason ? "needs_review" : "paid";
    if (reason) console.error(`[checkout] order ${order.reference} was paid but needs review: ${reason}`);

    await client.query(
      `UPDATE orders SET status = $2, clover_charge_id = $3, review_reason = $4, paid_at = now()
       WHERE id = $1`,
      [orderId, status, payment.chargeId, reason],
    );
    return status;
  });
}

export async function getOrder(orderId: string): Promise<Order | null> {
  return (await query<Order>("SELECT *, expires_at <= now() AS overdue FROM orders WHERE id = $1", [orderId]))[0] ?? null;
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

/** Payments nobody came back to check. Orders without a fingerprint predate Clover, so it can't be asked. */
export async function listOverdueOrders(mode: PaymentMode): Promise<string[]> {
  const rows = await query<{ id: string }>(
    `SELECT id FROM orders WHERE mode = $1 AND status = 'pending' AND fingerprint IS NOT NULL AND expires_at <= now()
     ORDER BY expires_at LIMIT 10`,
    [mode],
  );
  return rows.map((r) => r.id);
}

export async function readInventory(mode: PaymentMode): Promise<Map<string, { received: number; available: number }>> {
  const rows = await query<{ sku: string; received: number; available: number }>(
    "SELECT sku, received, available FROM inventory WHERE mode = $1",
    [mode],
  );
  return new Map(rows.map((r) => [r.sku, r]));
}
