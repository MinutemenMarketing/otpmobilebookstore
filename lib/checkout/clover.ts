import { randomUUID } from "node:crypto";
import type { CheckoutConfig } from "./config";
import type { Contact } from "./contact";
import type { PricedLine } from "./pricing";
import type { OrderTotals } from "./totals";

/**
 * Clover's Ecommerce API. Creating the order first and then paying it means every payment belongs to
 * one Clover order that can be looked up later, and that Clover itself refuses to charge twice.
 * https://docs.clover.com/dev/reference/postorders
 * https://docs.clover.com/dev/reference/postordersidpay
 */

/** `declined` and `refused` mean no money moved. `unknown` means it might have: look the order up. */
export type CloverFailure = "declined" | "refused" | "unknown";

export class CloverError extends Error {
  constructor(readonly failure: CloverFailure, message: string) {
    super(message);
  }
}

export interface CloverOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
  amount_paid?: number;
  charge?: string;
  source?: { address_zip_check?: string; cvc_check?: string };
}

interface CloverErrorBody {
  error?: { type?: string; code?: string; message?: string };
}

/** Clover allows 25 items on an order; shipping takes one. */
const MAX_ITEMS = 24;

const CARD_CODES = new Set([
  "card_declined", "expired_card", "incorrect_cvc", "invalid_cvc", "incorrect_number", "invalid_number",
  "invalid_expiry_month", "invalid_expiry_year", "invalid_card_type", "token_already_used",
]);

function classify(httpStatus: number, error: CloverErrorBody["error"]): CloverFailure {
  const { code, type } = error ?? {};
  if (code === "order_already_paid" || type === "idempotency_error") return "unknown";
  if (httpStatus >= 500 || httpStatus === 408 || httpStatus === 409) return "unknown";
  return type === "card_error" || (code && CARD_CODES.has(code)) ? "declined" : "refused";
}

// Together these stay under the route's 60 seconds, and well under PAYMENT_WINDOW in orders.ts.
const CREATE_TIMEOUT = 10_000;
const PAY_TIMEOUT = 40_000;
const LOOKUP_TIMEOUT = 8_000;

async function call(
  config: CheckoutConfig, method: "GET" | "POST", path: string, timeoutMs: number,
  body?: object, headers?: Record<string, string>,
): Promise<CloverOrder> {
  let response: Response;
  let data: (CloverOrder & CloverErrorBody) | null;
  try {
    response = await fetch(config.apiBase + path, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${config.privateToken}`,
        "Content-Type": "application/json",
        "User-Agent": "otpmobilebookstore/1.0",
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
    data = await response.json();
  } catch (err) {
    throw new CloverError("unknown", `${method} ${path}: no usable answer (${(err as Error).name})`);
  }
  if (!response.ok) {
    const { code, type, message } = data?.error ?? {};
    throw new CloverError(classify(response.status, data?.error), `${method} ${path}: ${response.status} ${code ?? type ?? ""} ${message ?? ""}`);
  }
  if (!data?.id) throw new CloverError("unknown", `${method} ${path}: answer has no order`);
  return data;
}

interface Item {
  type: "sku" | "shipping";
  description: string;
  amount: number;
  tax: number;
}

/**
 * Each cart line is sent as one item priced at the line's total, with the copies in its name, so the
 * sum can't depend on how Clover multiplies quantities.
 */
function orderItems(lines: PricedLine[], totals: OrderTotals, shippingLabel: string): Item[] {
  const items = lines.map((l, i): Item => ({
    type: "sku",
    description: `${l.quantity} x ${l.title}${l.variant ? ` (${l.variant})` : ""}`,
    amount: l.unitPriceCents * l.quantity,
    tax: totals.lineTaxCents[i],
  }));
  if (items.length > MAX_ITEMS) {
    const rest = items.splice(MAX_ITEMS - 1);
    items.push({
      type: "sku",
      description: rest.map((i) => i.description).join("; "),
      amount: rest.reduce((sum, i) => sum + i.amount, 0),
      tax: rest.reduce((sum, i) => sum + i.tax, 0),
    });
  }
  if (totals.shippingCents > 0) {
    items.push({ type: "shipping", description: shippingLabel, amount: totals.shippingCents, tax: totals.shippingTaxCents });
  }
  return items;
}

export function createCloverOrder(
  config: CheckoutConfig,
  order: { reference: string; lines: PricedLine[]; totals: OrderTotals; shippingLabel: string; contact: Contact },
): Promise<CloverOrder> {
  const { contact } = order;
  return call(config, "POST", "/v1/orders", CREATE_TIMEOUT, {
    currency: "usd",
    email: contact.email,
    items: orderItems(order.lines, order.totals, order.shippingLabel).map(({ tax, description, ...item }) => ({
      ...item,
      description: description.slice(0, 1000),
      currency: "usd",
      quantity: 1,
      ...(tax > 0 ? { tax_rates: [{ name: "Sales tax", tax_amount: tax }] } : {}),
    })),
    shipping: {
      name: contact.name,
      address: {
        line1: contact.address1,
        ...(contact.address2 ? { line2: contact.address2 } : {}),
        city: contact.city,
        state: contact.state,
        postal_code: contact.zip,
        country: "US",
      },
    },
    metadata: { website_order: order.reference },
  });
}

/** Never sent twice for one card token: after an unclear answer, look the order up instead. */
export function payCloverOrder(
  config: CheckoutConfig, cloverOrderId: string,
  payment: { cardToken: string; email: string; reference: string; ip: string },
): Promise<CloverOrder> {
  return call(config, "POST", `/v1/orders/${encodeURIComponent(cloverOrderId)}/pay`, PAY_TIMEOUT, {
    source: payment.cardToken,
    email: payment.email,
    ecomind: "ecom",
    external_reference_id: payment.reference.replace("-", " "), // 12 characters at most, no hyphens
  }, { "X-Forwarded-For": payment.ip, "Idempotency-Key": randomUUID() });
}

export function getCloverOrder(config: CheckoutConfig, cloverOrderId: string): Promise<CloverOrder> {
  return call(config, "GET", `/v1/orders/${encodeURIComponent(cloverOrderId)}`, LOOKUP_TIMEOUT);
}
