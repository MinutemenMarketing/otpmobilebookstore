import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { PaymentMode } from "./config";
import { query, transaction } from "./db";
import type { LineIssue, PricedLine } from "./pricing";

export type OrderStatus = "pending" | "paid" | "canceled" | "expired" | "failed" | "needs_review";

export interface Order {
  id: string;
  mode: PaymentMode;
  reference: string;
  status: OrderStatus;
  stripe_session_id: string | null;
  subtotal_cents: number;
  shipping_cents: number | null;
  tax_cents: number | null;
  total_cents: number | null;
  customer_email: string | null;
}

export interface PaymentDetails {
  sessionId: string;
  paymentIntentId: string | null;
  currency: string;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  customerName: string | null;
  customerEmail: string | null;
  shippingAddress: unknown;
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

/** Holds stock for every line, or for none of them, and records a pending order. */
export async function reserveOrder(mode: PaymentMode, lines: PricedLine[], expiresAt: Date) {
  const id = randomUUID();
  const reference = newReference();
  const subtotalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);

  await transaction(async (client) => {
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
    if (issues.length > 0) throw new StockError(issues);

    await client.query(
      `INSERT INTO orders (id, mode, reference, status, subtotal_cents, expires_at)
       VALUES ($1, $2, $3, 'pending', $4, $5)`,
      [id, mode, reference, subtotalCents, expiresAt],
    );
    for (const l of lines) {
      await client.query(
        `INSERT INTO order_items (order_id, sku, title, variant, unit_price_cents, quantity)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, l.sku, l.title, l.variant, l.unitPriceCents, l.quantity],
      );
    }
  });

  return { id, reference, subtotalCents };
}

export async function attachSession(orderId: string, sessionId: string): Promise<void> {
  await query("UPDATE orders SET stripe_session_id = $2 WHERE id = $1", [orderId, sessionId]);
}

/** Puts held stock back. Only a pending order can be released, so repeat calls do nothing. */
export async function releaseOrder(orderId: string, status: "canceled" | "expired" | "failed"): Promise<boolean> {
  return transaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE orders SET status = $2, released_at = now() WHERE id = $1 AND status = 'pending' RETURNING mode`,
      [orderId, status],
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
 * Records a payment Stripe has confirmed. Safe to call twice (webhook and success page).
 *
 * Money that doesn't line up with the order, or that arrives after the stock was released, becomes
 * `needs_review` instead of `paid` so a person looks at it before anything ships.
 */
export async function recordPayment(orderId: string, payment: PaymentDetails): Promise<OrderStatus | null> {
  return transaction(async (client) => {
    const { rows } = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const order = rows[0] as (Order & { currency: string }) | undefined;
    if (!order) return null;
    if (order.status === "paid" || order.status === "needs_review") return order.status;

    const matches =
      order.status === "pending" &&
      (order.stripe_session_id === null || order.stripe_session_id === payment.sessionId) &&
      order.currency === payment.currency &&
      order.subtotal_cents === payment.subtotalCents;
    const status: OrderStatus = matches ? "paid" : "needs_review";
    if (!matches) console.error(`[checkout] order ${order.reference} was paid but needs review (was ${order.status})`);

    await client.query(
      `UPDATE orders SET status = $2, stripe_session_id = $3, stripe_payment_intent_id = $4, shipping_cents = $5,
         tax_cents = $6, total_cents = $7, customer_name = $8, customer_email = $9, shipping_address = $10, paid_at = now()
       WHERE id = $1`,
      [orderId, status, payment.sessionId, payment.paymentIntentId, payment.shippingCents, payment.taxCents,
        payment.totalCents, payment.customerName, payment.customerEmail, JSON.stringify(payment.shippingAddress ?? null)],
    );
    return status;
  });
}

export async function getOrder(orderId: string): Promise<Order | null> {
  return (await query<Order>("SELECT * FROM orders WHERE id = $1", [orderId]))[0] ?? null;
}

export interface OrderItem {
  title: string;
  variant: string | null;
  unit_price_cents: number;
  quantity: number;
}

export async function getOrderItems(orderId: string): Promise<OrderItem[]> {
  return query<OrderItem>("SELECT title, variant, unit_price_cents, quantity FROM order_items WHERE order_id = $1 ORDER BY title", [orderId]);
}

export async function listOverdueOrders(mode: PaymentMode): Promise<Order[]> {
  return query<Order>(
    `SELECT * FROM orders WHERE mode = $1 AND status = 'pending' AND expires_at < now() - interval '1 minute'
     ORDER BY expires_at LIMIT 10`,
    [mode],
  );
}

export async function readInventory(mode: PaymentMode): Promise<Map<string, { received: number; available: number }>> {
  const rows = await query<{ sku: string; received: number; available: number }>(
    "SELECT sku, received, available FROM inventory WHERE mode = $1",
    [mode],
  );
  return new Map(rows.map((r) => [r.sku, r]));
}
