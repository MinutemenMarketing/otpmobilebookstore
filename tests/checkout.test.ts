/**
 * Checkout tests against a real Postgres server and a local stand-in for Clover's Ecommerce API.
 * Run with: TEST_DATABASE_URL=postgres://… npm test   (the database's tables are wiped)
 *
 * The stand-in follows Clover's documented requests and answers. It can't prove that Clover's own
 * sandbox behaves the same way: that needs the store's sandbox tokens (see README).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { getAllBooks, getTee } from "@/lib/catalog";
import { settleOrder, settleOverdueOrders, submitPayment, type Purchase } from "@/lib/checkout/checkout";
import { getCheckoutConfig, missingCheckoutSettings, type CheckoutConfig } from "@/lib/checkout/config";
import { parseContact } from "@/lib/checkout/contact";
import { closeDatabase, query } from "@/lib/checkout/db";
import { getOrder, getOrderItems, readInventory, recordPayment, StockError } from "@/lib/checkout/orders";
import { parseRequestedLines, priceLines, type PricedLine } from "@/lib/checkout/pricing";
import { orderTotals } from "@/lib/checkout/totals";
import { commerce } from "@/lib/commerce";

const env = process.env as Record<string, string | undefined>;

type Item = { type: string; amount: number; quantity: number; description: string; tax_rates?: Array<{ tax_amount: number }> };
type FakeOrder = Record<string, unknown> & { id: string; amount: number; status: string; items: Item[] };
type CreateBody = { items: Item[]; email: string; shipping: { name: string; address: Record<string, string> } };

/** What the stand-in does with the next payment. */
type PayBehaviour = "approve" | "decline" | "bad-token" | "charge-then-hang-up" | "charge-then-500" | "500" | "pending";

const cloverOrders = new Map<string, FakeOrder>();
let requests: Array<{ method: string; path: string; headers: IncomingHttpHeaders; body: Record<string, unknown> }> = [];
let payBehaviour: PayBehaviour = "approve";
let paidExtras: Record<string, unknown> = {};
let createBehaviour: "ok" | "500" | "wrong-total" = "ok";
let lookupDown = false;
let charges = 0;

const cloverServer = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const { method = "", url: path = "", headers } = req;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ method, path, headers, body });
    answer(res, method, path, body);
  });
});

function answer(res: ServerResponse, method: string, path: string, body: Record<string, unknown>) {
  const send = (status: number, data: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  const fail = (status: number, type: string, code?: string) => send(status, { error: { type, code, message: "stand-in" } });

  const [, id, action] = path.match(/^\/v1\/orders(?:\/([^/?]+))?(?:\/(pay))?$/) ?? [];
  if (method === "POST" && !id) {
    if (createBehaviour === "500") return fail(500, "api_error");
    const { items } = body as unknown as CreateBody;
    const amount = items.reduce((sum, i) => sum + i.amount * i.quantity + (i.tax_rates?.[0].tax_amount ?? 0), 0);
    const order: FakeOrder = {
      id: `CLOVER${cloverOrders.size + 1}`, object: "order", currency: "USD", status: "created", items,
      amount: createBehaviour === "wrong-total" ? amount + 1 : amount,
    };
    cloverOrders.set(order.id, order);
    return send(200, order);
  }
  const order = cloverOrders.get(id);
  if (!order) return fail(404, "invalid_request_error", "resource_missing");
  if (method === "GET") return lookupDown ? fail(500, "api_error") : send(200, order);
  if (action !== "pay") return fail(404, "invalid_request_error");

  if (order.status === "paid") return fail(400, "invalid_request_error", "order_already_paid");
  if (payBehaviour === "decline") return fail(402, "card_error", "card_declined");
  if (payBehaviour === "bad-token") return fail(401, "authentication_error");
  if (payBehaviour === "500") return fail(500, "api_error");
  if (payBehaviour === "pending") return send(200, order);
  charges++;
  Object.assign(order, {
    status: "paid", amount_paid: order.amount, charge: `CHARGE${charges}`,
    source: { brand: "VISA", last4: "4242", address_zip_check: "pass", cvc_check: "pass" }, ...paidExtras,
  });
  if (payBehaviour === "charge-then-hang-up") return res.destroy();
  if (payBehaviour === "charge-then-500") return fail(500, "api_error");
  send(200, order);
}

const books = getAllBooks();
const single = books.find((b) => b.stockCount === 1)!;
const several = books.find((b) => (b.stockCount ?? 0) >= 4)!;
const request = (book: typeof single, quantity = 1) => ({
  lineId: `book:${book.slug}:${book.formats[0].id}`, quantity, unitPriceCents: book.formats[0].priceCents,
});
const priced = (...lines: ReturnType<typeof request>[]): PricedLine[] => {
  const result = priceLines(lines);
  assert.deepEqual(result.issues, []);
  return result.lines;
};
const contact = {
  name: "Test Reader", email: "reader@example.com", address1: "1 Test St", address2: "", city: "Testville", state: "NY", zip: "10001",
};
const purchase = (lines: PricedLine[], overrides: Partial<Purchase> = {}): Purchase => ({
  orderId: randomUUID(), lines, contact, shipping: config.shippingRates[0],
  totals: orderTotals(lines, config.shippingRates[0], contact.state, config.salesTax),
  cardToken: "clv_test", ip: randomUUID(), ...overrides,
});
const available = async (book: typeof single) => (await readInventory("test")).get(book.isbn!)?.available;
const statusOf = async (orderId: string) => (await getOrder(orderId))?.status;
const orderCount = async () => (await query<{ n: number }>("SELECT count(*)::int AS n FROM orders"))[0].n;
const makeOverdue = (orderId: string) => query("UPDATE orders SET expires_at = now() - interval '1 second' WHERE id = $1", [orderId]);
const payRequests = () => requests.filter((r) => r.path.endsWith("/pay"));

let config: CheckoutConfig;

before(async () => {
  assert.ok(env.TEST_DATABASE_URL, "set TEST_DATABASE_URL");
  await new Promise<void>((done) => cloverServer.listen(0, "127.0.0.1", done));
  Object.assign(env, {
    NODE_ENV: "test", DATABASE_URL: env.TEST_DATABASE_URL, CLOVER_ENVIRONMENT: "sandbox",
    CLOVER_MERCHANT_ID: "TESTMERCHANT1", CLOVER_PUBLIC_TOKEN: "public-test", CLOVER_PRIVATE_TOKEN: "private-test",
    CLOVER_API_BASE: `http://127.0.0.1:${(cloverServer.address() as AddressInfo).port}`,
  });
  config = getCheckoutConfig()!;
  assert.ok(config);
});
beforeEach(async () => {
  await query("TRUNCATE orders, order_items, inventory");
  cloverOrders.clear();
  requests = [];
  payBehaviour = "approve";
  paidExtras = {};
  createBehaviour = "ok";
  lookupDown = false;
  charges = 0;
});
after(async () => {
  await closeDatabase();
  cloverServer.close();
});

test("a successful payment records the order once and lowers stock on the shop", async () => {
  const p = purchase(priced(request(several, 2)));
  assert.equal(await submitPayment(config, p), "paid");

  const order = (await getOrder(p.orderId))!;
  assert.equal(order.status, "paid");
  assert.equal(order.total_cents, p.totals.totalCents);
  assert.equal(order.shipping_cents, 500);
  assert.equal(order.tax_cents, p.totals.taxCents);
  assert.equal((await getOrderItems(p.orderId))[0].quantity, 2);
  const [row] = await query<Record<string, unknown>>("SELECT * FROM orders WHERE id = $1", [p.orderId]);
  assert.equal(row.customer_email, contact.email);
  assert.equal((row.shipping_address as { postal_code: string }).postal_code, contact.zip);
  assert.equal(row.clover_charge_id, "CHARGE1");
  assert.equal(await available(several), several.stockCount! - 2);
  assert.equal((await commerce.getBook(several.slug))!.stockCount, several.stockCount! - 2);
});

test("Clover gets our prices, tax, shipping, address and the shopper's IP, and never a card number", async () => {
  const p = purchase(priced(request(several, 2)), { ip: "203.0.113.7" });
  await submitPayment(config, p);
  const [create, pay] = requests;
  const { items, shipping, email } = create.body as unknown as CreateBody;
  const unit = several.formats[0].priceCents;
  assert.deepEqual(items.map((i) => [i.type, i.amount, i.quantity, i.tax_rates?.[0].tax_amount]), [
    ["sku", unit * 2, 1, Math.round(unit * 2 * 0.1)],
    ["shipping", 500, 1, 50],
  ]);
  assert.match(items[0].description, /^2 x /);
  assert.equal(email, contact.email);
  assert.deepEqual(shipping, { name: contact.name, address: { line1: "1 Test St", city: "Testville", state: "NY", postal_code: "10001", country: "US" } });
  assert.equal(create.headers.authorization, "Bearer private-test");
  assert.equal(pay.headers["x-forwarded-for"], "203.0.113.7");
  assert.match(String(pay.headers["idempotency-key"]), /^[0-9a-f-]{14}4/);
  assert.equal(pay.body.source, "clv_test");
  assert.match(String(pay.body.external_reference_id), /^OTP [0-9A-Z]{8}$/);
});

test("a declined card costs nothing, frees the book, and a retry pays the same order", async () => {
  payBehaviour = "decline";
  const p = purchase(priced(request(single)));
  assert.equal(await submitPayment(config, p), "declined");
  assert.equal(await statusOf(p.orderId), "failed");
  assert.equal(await available(single), 1);

  payBehaviour = "approve";
  assert.equal(await submitPayment(config, { ...p, cardToken: "clv_second" }), "paid");
  assert.equal(await orderCount(), 1);
  assert.equal(cloverOrders.size, 1);
  assert.equal(charges, 1);
  assert.equal(await available(single), 0);
});

test("the same purchase submitted again is recognised and not charged twice", async () => {
  const p = purchase(priced(request(several)));
  assert.equal(await submitPayment(config, p), "paid");
  assert.equal(await submitPayment(config, { ...p, cardToken: "clv_again" }), "paid");
  assert.equal(charges, 1);
  assert.equal(payRequests().length, 1);
  assert.equal(await orderCount(), 1);
  assert.equal(await available(several), several.stockCount! - 1);
});

test("20 copies of one submission at the same moment make one order and one charge", async () => {
  const p = purchase(priced(request(several)));
  const results = await Promise.all(Array.from({ length: 20 }, () => submitPayment(config, p)));
  assert.ok(results.every((r) => r === "paid" || r === "processing"), results.join());
  assert.equal(charges, 1);
  assert.equal(await orderCount(), 1);
  assert.equal(await available(several), several.stockCount! - 1);
  assert.equal(await settleOrder(config, p.orderId), "paid");
});

test("repeated reports of the same payment change nothing", async () => {
  const p = purchase(priced(request(several)));
  await submitPayment(config, p);
  const [before] = await query("SELECT * FROM orders WHERE id = $1", [p.orderId]);
  const report = {
    cloverOrderId: "CLOVER1", chargeId: "CHARGE1", currency: "usd",
    totalCents: p.totals.totalCents, paidCents: p.totals.totalCents, concern: null,
  };
  await Promise.all([
    ...Array.from({ length: 5 }, () => recordPayment(p.orderId, report)),
    ...Array.from({ length: 5 }, () => settleOrder(config, p.orderId)),
  ]);
  const [after] = await query("SELECT * FROM orders WHERE id = $1", [p.orderId]);
  assert.deepEqual(after, before);
  assert.equal(await available(several), several.stockCount! - 1);
});

for (const behaviour of ["charge-then-hang-up", "charge-then-500"] as const) {
  test(`if Clover's answer is lost (${behaviour}), its own record decides`, async () => {
    payBehaviour = behaviour;
    const p = purchase(priced(request(single)));
    assert.equal(await submitPayment(config, p), "paid");
    assert.equal(charges, 1);
    assert.equal(payRequests().length, 1, "the card is never sent twice");
    assert.equal(await available(single), 0);
  });
}

test("while Clover can't be reached the order stays open, holds the book, and can't be paid again", async () => {
  payBehaviour = "charge-then-hang-up";
  lookupDown = true;
  const p = purchase(priced(request(single)));
  assert.equal(await submitPayment(config, p), "processing");
  assert.equal(await submitPayment(config, { ...p, cardToken: "clv_impatient" }), "processing", "never claims the card wasn't charged");
  assert.equal(payRequests().length, 1);
  assert.equal(await available(single), 0);

  await makeOverdue(p.orderId);
  await settleOverdueOrders(config);
  assert.equal(await statusOf(p.orderId), "pending", "no answer is not the same as unpaid");

  lookupDown = false;
  await settleOverdueOrders(config);
  assert.equal(await statusOf(p.orderId), "paid");
  assert.equal(charges, 1);
  assert.equal(await available(single), 0);
});

test("a payment that never happened frees the book once Clover confirms it", async () => {
  payBehaviour = "500";
  const p = purchase(priced(request(single)));
  assert.equal(await submitPayment(config, p), "processing");
  assert.equal(await available(single), 0);
  await makeOverdue(p.orderId);
  await Promise.all([settleOverdueOrders(config), settleOverdueOrders(config), settleOrder(config, p.orderId)]);
  assert.equal(await statusOf(p.orderId), "failed");
  assert.equal(await available(single), 1);
});

test("an answer that isn't a payment is not treated as paid", async () => {
  payBehaviour = "pending";
  const p = purchase(priced(request(single)));
  assert.equal(await submitPayment(config, p), "processing");
  assert.equal(await statusOf(p.orderId), "pending");
});

test("a payment that only shows up after a retry is found, not charged again", async () => {
  payBehaviour = "500";
  const p = purchase(priced(request(single)));
  await submitPayment(config, p);
  await makeOverdue(p.orderId);
  assert.equal(await settleOrder(config, p.orderId), "unpaid");
  Object.assign(cloverOrders.get("CLOVER1")!, { status: "paid", amount_paid: p.totals.totalCents, charge: "LATE" });
  payBehaviour = "approve";
  assert.equal(await submitPayment(config, { ...p, cardToken: "clv_retry" }), "paid");
  assert.equal(charges, 0, "Clover refused a second charge on the same order");
  assert.equal(await available(single), 0);
});

test("rejected tokens and Clover outages before payment leave nothing held", async () => {
  payBehaviour = "bad-token";
  const p = purchase(priced(request(single)));
  await assert.rejects(submitPayment(config, p));
  assert.equal(await available(single), 1);
  payBehaviour = "approve";
  createBehaviour = "500";
  await assert.rejects(submitPayment(config, p));
  assert.equal(await available(single), 1);
  assert.equal(await statusOf(p.orderId), "failed");
  assert.equal(charges, 0);
});

test("if Clover totals the order differently, the card is never charged", async () => {
  createBehaviour = "wrong-total";
  await assert.rejects(submitPayment(config, purchase(priced(request(single)))), /expected/);
  assert.equal(payRequests().length, 0);
  assert.equal(await available(single), 1);
});

test("odd payments are held for review instead of marked paid", async () => {
  for (const extras of [{ amount_paid: 1 }, { source: { cvc_check: "failed" } }, { source: { address_zip_check: "failed" } }, { status: "refunded" }]) {
    paidExtras = extras;
    const p = purchase(priced(request(several)));
    assert.equal(await submitPayment(config, p), "paid", "the shopper still gets a receipt");
    assert.equal(await statusOf(p.orderId), "needs_review", JSON.stringify(extras));
    await query("TRUNCATE inventory");
  }
});

test("a sold-out book is refused, nothing else in the cart is held, and Clover isn't contacted", async () => {
  await submitPayment(config, purchase(priced(request(single))));
  requests = [];
  const p = purchase(priced(request(several), request(single)));
  await assert.rejects(
    submitPayment(config, p),
    (err) => err instanceof StockError && err.issues.length === 1 && err.issues[0].available === 0,
  );
  assert.equal((await available(several)) ?? several.stockCount, several.stockCount);
  assert.equal(await getOrder(p.orderId), null);
  assert.equal(requests.length, 0);
  assert.equal((await commerce.getBook(single.slug))!.availability, "out-of-stock");
});

test("25 people racing for the last copy: exactly one is charged", async () => {
  const results = await Promise.allSettled(Array.from({ length: 25 }, () => submitPayment(config, purchase(priced(request(single))))));
  assert.equal(results.filter((r) => r.status === "fulfilled" && r.value === "paid").length, 1);
  assert.ok(results.every((r) => r.status === "fulfilled" || r.reason instanceof StockError));
  assert.equal(charges, 1);
  assert.equal(await available(single), 0);
});

test("overlapping carts in opposite order never deadlock or oversell", async () => {
  const other = books.find((b) => b !== several && (b.stockCount ?? 0) >= 4)!;
  const results = await Promise.allSettled(
    Array.from({ length: 24 }, (_, i) =>
      submitPayment(config, purchase(i % 2 ? priced(request(several), request(other)) : priced(request(other), request(several))))),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, Math.min(several.stockCount!, other.stockCount!));
  assert.ok(results.every((r) => r.status === "fulfilled" || r.reason instanceof StockError));
});

test("an order id can't be reused for a different cart or address", async () => {
  const p = purchase(priced(request(several)));
  await submitPayment(config, p);
  const lines = priced(request(several, 2));
  assert.equal(await submitPayment(config, { ...p, lines, totals: orderTotals(lines, p.shipping, "NY", config.salesTax) }), "order_changed");
  assert.equal(await submitPayment(config, { ...p, contact: { ...contact, address1: "2 Other St" } }), "order_changed");
  assert.equal(charges, 1);
});

test("someone testing stolen cards is cut off after 10 tries, and nobody else is", async () => {
  payBehaviour = "decline";
  const ip = "198.51.100.9";
  for (let i = 0; i < 10; i++) assert.equal(await submitPayment(config, purchase(priced(request(several)), { ip })), "declined");
  payBehaviour = "approve";
  assert.equal(await submitPayment(config, purchase(priced(request(several)), { ip })), "too_many_tries");
  assert.equal(payRequests().length, 10);
  assert.equal(await submitPayment(config, purchase(priced(request(several)))), "paid");
});

test("a cart with more titles than Clover allows on one order still adds up", async () => {
  const lines = priced(...books.filter((b) => priceLines([request(b)]).issues.length === 0).slice(0, 30).map((b) => request(b)));
  const p = purchase(lines);
  assert.equal(await submitPayment(config, p), "paid");
  const { items } = requests[0].body as unknown as CreateBody;
  assert.equal(items.length, 25);
  assert.equal(cloverOrders.get("CLOVER1")!.amount, p.totals.totalCents);
  assert.equal((await getOrderItems(p.orderId)).length, 30);
});

test("tax follows the shipping state, and states without a rule pay none", () => {
  const lines = [{ unitPriceCents: 1899, quantity: 2 }, { unitPriceCents: 999, quantity: 1 }];
  const shipping = { id: "s", label: "Shipping", amountCents: 500 };
  const rules = [{ state: "NY", rate: 0.1, taxesShipping: true }, { state: "NJ", rate: 0.05, taxesShipping: false }];
  assert.equal(orderTotals(lines, shipping, "NY", rules).taxCents, 380 + 100 + 50);
  assert.equal(orderTotals(lines, shipping, "NJ", rules).taxCents, 190 + 50);
  assert.equal(orderTotals(lines, shipping, "CA", rules).totalCents, 4797 + 500);
});

test("a higher catalog count is a restock; a lower one is ignored", async () => {
  const [line] = priced(request(several));
  const buy = (received: number) => submitPayment(config, purchase([{ ...line, received }]));
  await buy(line.received);
  await buy(line.received + 3);
  assert.equal(await available(several), line.received + 3 - 2);
  await buy(1);
  assert.equal(await available(several), line.received + 3 - 3);
});

test("the browser can't set prices or buy things that aren't for sale", () => {
  const cheap = priceLines([{ ...request(single), unitPriceCents: 1 }]);
  assert.deepEqual(cheap.issues, [{ lineId: request(single).lineId, kind: "price_changed", unitPriceCents: single.formats[0].priceCents }]);
  const tee = getTee();
  for (const lineId of ["book:not-a-book:paperback", "book:all-signs-point-to-malibu:paperback", `apparel:${tee.slug}:m`, "junk"]) {
    if (lineId.startsWith("apparel") && !tee.demoPricing) continue;
    assert.equal(priceLines([{ lineId, quantity: 1, unitPriceCents: 0 }]).issues[0].kind, "unavailable");
  }
  for (const bad of [null, [], [{ lineId: "x", quantity: 0, unitPriceCents: 1 }], [{ lineId: "x", quantity: 1.5, unitPriceCents: 1 }], [request(single), request(single)]]) {
    assert.equal(parseRequestedLines(bad), null);
  }
});

test("the server checks the address again", () => {
  assert.deepEqual(parseContact({ ...contact, name: "  Test Reader " }), contact);
  for (const bad of [null, {}, { ...contact, email: "nope" }, { ...contact, state: "ZZ" }, { ...contact, state: "toString" }, { ...contact, zip: "123" }, { ...contact, city: 5 }, { ...contact, name: "x".repeat(201) }]) {
    assert.equal(parseContact(bad), null);
  }
});

test("checkout stays closed until every setting is right, and live payments need their own switch", () => {
  const saved = { ...env };
  try {
    env.VERCEL_ENV = "production";
    assert.equal(getCheckoutConfig(), null, "sandbox in production");
    env.CLOVER_ENVIRONMENT = "production";
    assert.ok(missingCheckoutSettings().includes("CLOVER_LIVE_PAYMENTS"));
    env.CLOVER_LIVE_PAYMENTS = "on";
    assert.ok(!missingCheckoutSettings().includes("CLOVER_LIVE_PAYMENTS"));
    env.VERCEL_ENV = "preview";
    assert.equal(getCheckoutConfig(), null, "live tokens on a preview");
    env.CLOVER_ENVIRONMENT = "sandbox";
    assert.equal(getCheckoutConfig()?.mode, "test");
    env.VERCEL = "1";
    assert.equal(getCheckoutConfig()?.apiBase, "https://scl-sandbox.dev.clover.com", "the test stand-in is ignored on Vercel");
    env.CLOVER_PUBLIC_TOKEN = env.CLOVER_PRIVATE_TOKEN;
    assert.equal(getCheckoutConfig(), null, "the private token must never reach the browser");
    for (const name of ["CLOVER_ENVIRONMENT", "CLOVER_MERCHANT_ID", "CLOVER_PUBLIC_TOKEN", "CLOVER_PRIVATE_TOKEN", "DATABASE_URL", "POSTGRES_URL"]) env[name] = "";
    assert.deepEqual(missingCheckoutSettings(), ["CLOVER_ENVIRONMENT", "CLOVER_MERCHANT_ID", "CLOVER_PUBLIC_TOKEN", "CLOVER_PRIVATE_TOKEN", "DATABASE_URL"]);
  } finally {
    for (const name of ["VERCEL", "VERCEL_ENV", "POSTGRES_URL", "CLOVER_LIVE_PAYMENTS"]) delete env[name];
    Object.assign(env, saved);
  }
});

test("a database from the Stripe version keeps its orders and takes new ones", async () => {
  await closeDatabase();
  const db = new Client(env.TEST_DATABASE_URL);
  await db.connect();
  try {
    await db.query("DROP TABLE order_items, orders");
    // The orders table exactly as commit 9f717d8 created it.
    await db.query(`CREATE TABLE orders (
      id uuid PRIMARY KEY, mode text NOT NULL CHECK (mode IN ('test', 'live')), reference text NOT NULL UNIQUE,
      status text NOT NULL CHECK (status IN ('pending', 'paid', 'canceled', 'expired', 'failed', 'needs_review')),
      stripe_session_id text UNIQUE, stripe_payment_intent_id text, currency text NOT NULL DEFAULT 'usd',
      subtotal_cents integer NOT NULL, shipping_cents integer, tax_cents integer, total_cents integer,
      customer_name text, customer_email text, shipping_address jsonb, created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL, paid_at timestamptz, released_at timestamptz)`);
    const [paid, waiting] = [randomUUID(), randomUUID()];
    await db.query(
      `INSERT INTO orders (id, mode, reference, status, stripe_session_id, subtotal_cents, total_cents, expires_at)
       VALUES ($1, 'test', 'OTP-OLDPAID1', 'paid', 'cs_test_old', 1899, 2399, now()), ($2, 'test', 'OTP-OLDWAIT1', 'pending', 'cs_test_wait', 999, NULL, now() - interval '1 day')`,
      [paid, waiting],
    );

    assert.equal(await submitPayment(config, purchase(priced(request(several)))), "paid");
    await settleOverdueOrders(config);
    const { rows } = await db.query("SELECT id, status, stripe_session_id, total_cents FROM orders WHERE reference LIKE 'OTP-OLD%' ORDER BY reference");
    assert.deepEqual(rows, [
      { id: paid, status: "paid", stripe_session_id: "cs_test_old", total_cents: 2399 },
      { id: waiting, status: "pending", stripe_session_id: "cs_test_wait", total_cents: null },
    ]);
    assert.equal(await settleOrder(config, paid), "paid");
  } finally {
    await db.end();
    await query("DROP TABLE order_items, orders");
    await closeDatabase();
  }
});
