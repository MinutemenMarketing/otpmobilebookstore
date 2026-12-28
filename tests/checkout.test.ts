/**
 * Checkout tests against a real Postgres server and a local stand-in for Stripe's API.
 * Run with: TEST_DATABASE_URL=postgres://… npm test   (the database's tables are wiped)
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import Stripe from "stripe";
import { getAllBooks, getTee } from "@/lib/catalog";
import { getCheckoutConfig, missingCheckoutSettings, type CheckoutConfig } from "@/lib/checkout/config";
import { closeDatabase, query } from "@/lib/checkout/db";
import { getOrder, readInventory, reserveOrder, StockError } from "@/lib/checkout/orders";
import { parseRequestedLines, priceLines, type PricedLine } from "@/lib/checkout/pricing";
import { cancelOrder, handleWebhook, settleOverdueOrders, startCheckout } from "@/lib/checkout/stripe";
import { commerce } from "@/lib/commerce";

const env = process.env as Record<string, string | undefined>;
const WEBHOOK_SECRET = "whsec_local_test_only";

type FakeSession = Record<string, unknown> & { id: string; status: string; client_reference_id: string };
const sessions = new Map<string, FakeSession>();
let requests: Array<{ path: string; body: URLSearchParams }> = [];
let failCreate = false;
let taxStatus = "active";
let webhooksCreated = 0;
const AUTO_SECRET = "whsec_auto_test_only";

const stripeServer = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const path = req.url ?? "";
    const body = new URLSearchParams(raw);
    requests.push({ path, body });
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (path === "/v1/tax/settings") return send(200, { object: "tax.settings", status: taxStatus });
    if (path === "/v1/webhook_endpoints") {
      webhooksCreated++;
      return send(200, { id: "we_1", object: "webhook_endpoint", secret: AUTO_SECRET, url: body.get("url") });
    }
    const [, id, action] = path.match(/^\/v1\/checkout\/sessions(?:\/([^/?]+))?(?:\/(expire))?/) ?? [];
    if (!id) {
      if (failCreate) return send(400, { error: { type: "invalid_request_error", message: "nope" } });
      let subtotal = 0;
      for (let i = 0; body.has(`line_items[${i}][quantity]`); i++) {
        subtotal += Number(body.get(`line_items[${i}][quantity]`)) * Number(body.get(`line_items[${i}][price_data][unit_amount]`));
      }
      const session: FakeSession = {
        id: `cs_test_${sessions.size + 1}`, object: "checkout.session", status: "open", payment_status: "unpaid",
        client_reference_id: body.get("client_reference_id")!, currency: "usd", amount_subtotal: subtotal,
        url: "https://checkout.stripe.test/pay",
      };
      sessions.set(session.id, session);
      return send(200, session);
    }
    const session = sessions.get(id);
    if (!session) return send(404, { error: { type: "invalid_request_error", message: "no such session" } });
    if (action === "expire") {
      if (session.status !== "open") return send(400, { error: { type: "invalid_request_error", message: "not open" } });
      session.status = "expired";
    }
    return send(200, session);
  });
});

function pay(sessionId: string, overrides: Record<string, unknown> = {}) {
  const s = sessions.get(sessionId)!;
  Object.assign(s, {
    status: "complete", payment_status: "paid", payment_intent: `pi_${sessionId}`,
    total_details: { amount_shipping: 500, amount_tax: 100 }, amount_total: (s.amount_subtotal as number) + 600,
    customer_details: { email: "reader@example.com", name: "Test Reader" },
    collected_information: { shipping_details: { name: "Test Reader", address: { country: "US" } } },
    ...overrides,
  });
}

function sendWebhook(type: string, sessionId: string, secret = WEBHOOK_SECRET, using = config) {
  const payload = JSON.stringify({ id: `evt_${type}`, object: "event", type, data: { object: sessions.get(sessionId) } });
  const signature = new Stripe("sk_test_local").webhooks.generateTestHeaderString({ payload, secret });
  return handleWebhook(using, payload, signature);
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
const available = async (book: typeof single) => (await readInventory("test")).get(book.isbn!)?.available;
const sessionOf = async (orderId: string) => (await getOrder(orderId))!.stripe_session_id!;

let config: CheckoutConfig;

before(async () => {
  assert.ok(env.TEST_DATABASE_URL, "set TEST_DATABASE_URL");
  await new Promise<void>((done) => stripeServer.listen(0, "127.0.0.1", done));
  Object.assign(env, {
    NODE_ENV: "test", DATABASE_URL: env.TEST_DATABASE_URL, STRIPE_SECRET_KEY: "sk_test_local",
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_API_BASE: `http://127.0.0.1:${(stripeServer.address() as AddressInfo).port}`,
  });
  config = getCheckoutConfig()!;
  assert.ok(config);
});
beforeEach(async () => {
  await query("TRUNCATE orders, order_items, inventory, stripe_webhooks");
  requests = [];
  failCreate = false;
  taxStatus = "active";
  webhooksCreated = 0;
});
after(async () => {
  await closeDatabase();
  stripeServer.close();
});

test("a paid order is recorded once and lowers stock on the shop", async () => {
  const { orderId, url } = await startCheckout(config, priced(request(several, 2)), "https://shop.test");
  assert.equal(url, "https://checkout.stripe.test/pay");
  assert.equal((await getOrder(orderId))!.status, "pending");

  const sessionId = await sessionOf(orderId);
  pay(sessionId);
  await sendWebhook("checkout.session.completed", sessionId);
  await sendWebhook("checkout.session.completed", sessionId);

  const order = (await getOrder(orderId))!;
  assert.equal(order.status, "paid");
  assert.equal(order.shipping_cents, 500);
  assert.equal(order.tax_cents, 100);
  assert.equal(await available(several), several.stockCount! - 2);
  assert.equal((await commerce.getBook(several.slug))!.stockCount, several.stockCount! - 2);
});

test("Stripe is asked for our price, tax, shipping and the right order", async () => {
  await startCheckout(config, priced(request(several, 2)), "https://shop.test");
  const { body } = requests.find((r) => r.path === "/v1/checkout/sessions")!;
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), String(several.formats[0].priceCents));
  assert.equal(body.get("line_items[0][price_data][product_data][tax_code]"), "txcd_35010000");
  assert.equal(body.get("automatic_tax[enabled]"), "true");
  assert.equal(body.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"), "500");
  assert.equal(body.get("shipping_options[0][shipping_rate_data][tax_code]"), "txcd_92010001");
  assert.equal(body.get("shipping_address_collection[allowed_countries][0]"), "US");
  assert.equal(body.get("success_url"), "https://shop.test/checkout/success?session_id={CHECKOUT_SESSION_ID}");
});

test("a test order skips tax until Stripe Tax is set up; a live order never does", async () => {
  taxStatus = "pending";
  const taxSent = () => requests.findLast((r) => r.path === "/v1/checkout/sessions")!.body.get("automatic_tax[enabled]");
  await startCheckout(config, priced(request(several)), "https://shop.test");
  assert.equal(taxSent(), "false");
  await startCheckout({ ...config, mode: "live" }, priced(request(several)), "https://shop.test");
  assert.equal(taxSent(), "true");
});

test("the site registers one webhook for itself and trusts only its signature", async () => {
  const auto = { ...config, webhookSecret: null };
  env.VERCEL_BRANCH_URL = "preview.shop.test";
  try {
    const orders = await Promise.all(
      Array.from({ length: 4 }, () => startCheckout(auto, priced(request(several)), "https://shop.test")),
    );
    assert.equal(webhooksCreated, 1);
    assert.equal(requests.find((r) => r.path === "/v1/webhook_endpoints")!.body.get("url"), "https://preview.shop.test/api/stripe/webhook");

    const { orderId } = orders[0];
    const sessionId = await sessionOf(orderId);
    pay(sessionId);
    await assert.rejects(sendWebhook("checkout.session.completed", sessionId, "whsec_wrong", auto), Stripe.errors.StripeSignatureVerificationError);
    assert.equal((await getOrder(orderId))!.status, "pending");
    await sendWebhook("checkout.session.completed", sessionId, AUTO_SECRET, auto);
    assert.equal((await getOrder(orderId))!.status, "paid");
  } finally {
    delete env.VERCEL_BRANCH_URL;
  }
});

test("canceling puts the book back and leaves the order unpaid", async () => {
  const { orderId } = await startCheckout(config, priced(request(single)), "https://shop.test");
  assert.equal(await available(single), 0);
  assert.equal((await commerce.getBook(single.slug))!.availability, "out-of-stock");
  assert.equal(await cancelOrder(config, orderId), "canceled");
  assert.equal(await cancelOrder(config, orderId), "canceled");
  assert.equal(await available(single), 1);
});

test("canceling an order that was just paid keeps it paid", async () => {
  const { orderId } = await startCheckout(config, priced(request(single)), "https://shop.test");
  pay(await sessionOf(orderId));
  assert.equal(await cancelOrder(config, orderId), "paid");
  assert.equal(await available(single), 0);
});

test("an out-of-stock book is refused and nothing else in the cart is held", async () => {
  await startCheckout(config, priced(request(single)), "https://shop.test");
  await assert.rejects(
    startCheckout(config, priced(request(several), request(single)), "https://shop.test"),
    (err) => err instanceof StockError && err.issues.length === 1 && err.issues[0].available === 0,
  );
  assert.equal(await available(several) ?? several.stockCount, several.stockCount);
});

test("25 people racing for the last copy: exactly one gets it", async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 25 }, () => reserveOrder("test", priced(request(single)), new Date(Date.now() + 60_000))),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.every((r) => r.status === "fulfilled" || r.reason instanceof StockError));
  assert.equal(await available(single), 0);
});

test("overlapping carts in opposite order never deadlock or oversell", async () => {
  const other = books.find((b) => b !== several && (b.stockCount ?? 0) >= 4)!;
  const results = await Promise.allSettled(
    Array.from({ length: 24 }, (_, i) =>
      reserveOrder("test", i % 2 ? priced(request(several), request(other)) : priced(request(other), request(several)), new Date(Date.now() + 60_000))),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, Math.min(several.stockCount!, other.stockCount!));
  assert.ok(results.every((r) => r.status === "fulfilled" || r.reason instanceof StockError));
});

test("an expired payment page releases the hold, by webhook or by the overdue check", async () => {
  const first = await startCheckout(config, priced(request(single)), "https://shop.test");
  const firstSession = await sessionOf(first.orderId);
  sessions.get(firstSession)!.status = "expired";
  await sendWebhook("checkout.session.expired", firstSession);
  await sendWebhook("checkout.session.expired", firstSession);
  assert.equal(await available(single), 1);

  const second = await startCheckout(config, priced(request(single)), "https://shop.test");
  sessions.get(await sessionOf(second.orderId))!.status = "expired";
  await query("UPDATE orders SET expires_at = now() - interval '5 minutes' WHERE id = $1", [second.orderId]);
  await settleOverdueOrders(config);
  assert.equal((await getOrder(second.orderId))!.status, "expired");
  assert.equal(await available(single), 1);
});

test("the overdue check finds a payment whose webhook never came", async () => {
  const { orderId } = await startCheckout(config, priced(request(single)), "https://shop.test");
  pay(await sessionOf(orderId));
  await query("UPDATE orders SET expires_at = now() - interval '5 minutes' WHERE id = $1", [orderId]);
  await settleOverdueOrders(config);
  assert.equal((await getOrder(orderId))!.status, "paid");
  assert.equal(await available(single), 0);
});

test("a completed but unpaid session is not treated as paid", async () => {
  const { orderId } = await startCheckout(config, priced(request(single)), "https://shop.test");
  const sessionId = await sessionOf(orderId);
  pay(sessionId, { payment_status: "unpaid" });
  await sendWebhook("checkout.session.completed", sessionId);
  assert.equal((await getOrder(orderId))!.status, "pending");
});

test("a payment that doesn't match the order is held for review", async () => {
  const { orderId } = await startCheckout(config, priced(request(single)), "https://shop.test");
  const sessionId = await sessionOf(orderId);
  pay(sessionId, { amount_subtotal: 1 });
  await sendWebhook("checkout.session.completed", sessionId);
  assert.equal((await getOrder(orderId))!.status, "needs_review");
});

test("a forged webhook is rejected", async () => {
  const { orderId } = await startCheckout(config, priced(request(single)), "https://shop.test");
  const sessionId = await sessionOf(orderId);
  pay(sessionId);
  await assert.rejects(sendWebhook("checkout.session.completed", sessionId, "whsec_wrong"), Stripe.errors.StripeSignatureVerificationError);
  assert.equal((await getOrder(orderId))!.status, "pending");
});

test("if Stripe refuses the session, the stock goes back", async () => {
  failCreate = true;
  await assert.rejects(startCheckout(config, priced(request(single)), "https://shop.test"));
  assert.equal(await available(single), 1);
});

test("a higher catalog count is a restock; a lower one is ignored", async () => {
  const [line] = priced(request(several));
  await reserveOrder("test", [line], new Date(Date.now() + 60_000));
  await reserveOrder("test", [{ ...line, received: line.received + 3 }], new Date(Date.now() + 60_000));
  assert.equal(await available(several), line.received + 3 - 2);
  await reserveOrder("test", [{ ...line, received: 1 }], new Date(Date.now() + 60_000));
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

test("checkout stays closed with missing or wrong-environment keys", () => {
  const saved = { ...env };
  try {
    env.VERCEL_ENV = "production";
    assert.equal(getCheckoutConfig(), null, "test key in production");
    env.STRIPE_SECRET_KEY = "sk_live_x";
    env.VERCEL_ENV = "preview";
    assert.equal(getCheckoutConfig(), null, "live key on a preview");
    env.STRIPE_SECRET_KEY = "sk_test_x";
    assert.equal(getCheckoutConfig()?.mode, "test");
    env.STRIPE_WEBHOOK_SECRET = "";
    assert.deepEqual(missingCheckoutSettings(), [], "the webhook registers itself");
    env.DATABASE_URL = "";
    env.POSTGRES_URL = "";
    env.STRIPE_SECRET_KEY = "";
    assert.deepEqual(missingCheckoutSettings(), ["STRIPE_SECRET_KEY", "DATABASE_URL"]);
  } finally {
    delete env.VERCEL_ENV;
    delete env.POSTGRES_URL;
    Object.assign(env, saved);
  }
});
