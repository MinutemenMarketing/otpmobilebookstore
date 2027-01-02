/**
 * Checkout tests against a real Postgres server and a local stand-in for Clover's Hosted Checkout.
 * Run with: TEST_DATABASE_URL=postgres://… npm test   (the database's tables are wiped)
 *
 * The stand-in follows Clover's documented requests, answers and signed notices. It can't prove that
 * Clover's own sandbox behaves the same way: that needs the store's sandbox tokens (see README).
 */
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { getAllBooks, getTee } from "@/lib/catalog";
import { isAwaitingNotice, startCheckout, type Purchase } from "@/lib/checkout/checkout";
import { getCheckoutConfig, getWebhookConfig, missingCheckoutSettings, testerCode, type CheckoutConfig } from "@/lib/checkout/config";
import { contactFromOrder, EMPTY_CONTACT, parseContact } from "@/lib/checkout/contact";
import { closeDatabase, query } from "@/lib/checkout/db";
import { deliversTo, FULFILLMENT, TEST_FULFILLMENT, type FulfillmentMethod } from "@/lib/checkout/fulfillment";
import { getOrder, getOrderItems, noteReturn, readInventory, recordNotice, settleOverdueOrders, StockError } from "@/lib/checkout/orders";
import { parseRequestedLines, priceLines, type PricedLine } from "@/lib/checkout/pricing";
import { passMatches, testerPass } from "@/lib/checkout/tester";
import { orderTotals } from "@/lib/checkout/totals";
import { quoteCart, readMeasured, saveMeasured } from "@/lib/checkout/measurements";
import { isFromClover, readNotice } from "@/lib/checkout/webhook";
import { commerce } from "@/lib/commerce";
import { ownerCode, ownerPass, ownerPassValid } from "@/lib/owner/access";
import { listOwnerOrders, pirateShipCsv, updateFulfillment } from "@/lib/owner/orders";

const env = process.env as Record<string, string | undefined>;
const SECRET = "signing-secret-test";
const MERCHANT = "TESTMERCHANT1";

type LineItem = { name: string; price: number; unitQty: number; note?: string; taxRates?: Array<{ id: string; name: string; rate: number }> };
interface SessionBody {
  customer: { firstName: string; lastName: string; email: string; address?: Record<string, string> };
  redirectUrls: Record<string, string>;
  tips: { enabled: boolean };
  shoppingCart: { lineItems: LineItem[] };
}
interface Session {
  id: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: SessionBody;
  /** Worked out the way Clover documents it: tax once per rate, on everything it applies to. */
  total: number;
}

let sessions: Session[] = [];
let cloverAnswer: "ok" | "500" | "bad-token" | "hang-up" | "phishing-link" | "no-link" = "ok";

const cloverServer = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (cloverAnswer === "500") return send(500, { error: { type: "api_error", message: "stand-in" } });
    if (cloverAnswer === "bad-token") return send(401, { message: "401 Unauthorized" });
    if (cloverAnswer === "hang-up") return res.destroy();
    const body = JSON.parse(raw) as SessionBody;
    const items = body.shoppingCart.lineItems;
    const taxed = items.reduce((sum, i) => sum + (i.taxRates ? i.price * i.unitQty : 0), 0);
    const rate = items.find((i) => i.taxRates)?.taxRates![0].rate ?? 0;
    const total = items.reduce((sum, i) => sum + i.price * i.unitQty, 0) + Math.round((taxed * rate) / 1e7);
    const id = randomUUID();
    sessions.push({ id, path: `${req.method} ${req.url}`, headers: req.headers, body, total });
    send(200, {
      href: cloverAnswer === "no-link" ? undefined
        : cloverAnswer === "phishing-link" ? `https://clover.com.evil.example/${id}` : `https://sandbox.dev.clover.com/checkout/${id}`,
      checkoutSessionId: id, createdTime: Date.now(), expirationTime: Date.now() + 15 * 60_000,
    });
  });
});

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
  firstName: "Test", lastName: "Reader", email: "reader@example.com", address1: "1 Test St", address2: "", city: "Testville", state: "NY", zip: "10001",
};
const [pickup, delivery] = TEST_FULFILLMENT.filter((rule) => rule.kind !== "shipping");
const shipping: FulfillmentMethod = {
  kind: "shipping", id: "test-ground", label: "Shipping (sample price)", service: "ground-advantage", amountCents: 500,
  parcel: { packageName: "Sample mailer", packageKind: "mailer", weightOz: 14, lengthIn: 12, widthIn: 10, heightIn: 2 },
};
const purchase = (lines: PricedLine[], overrides: Partial<Purchase> = {}): Purchase => {
  const p = { contact, method: shipping, ...overrides };
  return {
    orderId: randomUUID(), lines, totals: orderTotals(lines, p.method, p.contact.state, config.salesTax),
    ip: randomUUID(), origin: "https://shop.example", previousOrderId: null, again: false, ...p,
  };
};
const open = async (p: Purchase) => {
  const result = await startCheckout(config, p);
  assert.equal(result.status, "redirect", JSON.stringify(result));
  return sessions.find((s) => result.status === "redirect" && result.url.endsWith(s.id))!;
};
const available = async (book: typeof single) => (await readInventory("test")).get(book.isbn!)?.available;
const statusOf = async (orderId: string) => (await getOrder(orderId))?.status;
const orderCount = async () => (await query<{ n: number }>("SELECT count(*)::int AS n FROM orders"))[0].n;
const reasonFor = async (orderId: string) =>
  (await query<{ review_reason: string | null }>("SELECT review_reason FROM orders WHERE id = $1", [orderId]))[0].review_reason;
const makeOverdue = (orderId: string) =>
  query("UPDATE orders SET expires_at = now() - interval '1 second', session_expires_at = now() - interval '11 minutes' WHERE id = $1", [orderId]);

const sign = (body: string, secret = SECRET, time = "1642599079") =>
  `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`;
const noticeBody = (session: Session, change: Record<string, unknown> = {}) =>
  JSON.stringify({
    createdTime: Date.now(), message: `Approved for ${session.total}`, status: "APPROVED", type: "PAYMENT",
    id: `PAY-${session.id}`, merchantId: MERCHANT, data: session.id, ...change,
  });
/** The same three steps as the webhook route. */
async function deliver(session: Session, change: Record<string, unknown> = {}) {
  const body = noticeBody(session, change);
  assert.ok(isFromClover(body, sign(body), SECRET));
  return recordNotice("test", readNotice(body)!, MERCHANT);
}
const decline = (session: Session) => deliver(session, { status: "DECLINED", message: `Decline for ${session.total}`, id: randomUUID() });

let config: CheckoutConfig;

before(async () => {
  assert.ok(env.TEST_DATABASE_URL, "set TEST_DATABASE_URL");
  await new Promise<void>((done) => cloverServer.listen(0, "127.0.0.1", done));
  Object.assign(env, {
    NODE_ENV: "test", DATABASE_URL: env.TEST_DATABASE_URL, CLOVER_ENVIRONMENT: "sandbox",
    CLOVER_MERCHANT_ID: MERCHANT, CLOVER_PRIVATE_TOKEN: "private-test", CLOVER_WEBHOOK_SECRET: SECRET,
    CLOVER_TEST_TAX_RATE_ID: "TAXRATE1",
    CLOVER_API_BASE: `http://127.0.0.1:${(cloverServer.address() as AddressInfo).port}`,
  });
  config = getCheckoutConfig()!;
  assert.ok(config);
});
beforeEach(async () => {
  await query("TRUNCATE orders, order_items, inventory, measurements, owner_failed_sign_ins");
  sessions = [];
  cloverAnswer = "ok";
});
after(async () => {
  await closeDatabase();
  cloverServer.close();
});

test("Clover gets our prices, tax, shopper details and return addresses, and no tips", async () => {
  await open(purchase(priced(request(several, 2))));
  const [{ path, headers, body }] = sessions;
  assert.equal(path, "POST /invoicingcheckoutservice/v1/checkouts");
  assert.equal(headers.authorization, "Bearer private-test");
  assert.equal(headers["x-clover-merchant-id"], MERCHANT);
  assert.ok(headers["user-agent"]);
  const taxRates = [{ id: "TAXRATE1", name: "Test tax", rate: 1_000_000 }];
  const [book, ship] = body.shoppingCart.lineItems;
  assert.deepEqual([book.price, book.unitQty, book.taxRates], [several.formats[0].priceCents, 2, taxRates]);
  assert.match(book.note!, /^Website order OTP-[0-9A-Z]{8}\. Shipping/);
  assert.deepEqual([ship.price, ship.unitQty, ship.taxRates], [500, 1, taxRates]);
  assert.deepEqual(body.customer, {
    firstName: "Test", lastName: "Reader", email: "reader@example.com",
    address: { address1: "1 Test St", address2: "", city: "Testville", state: "NY", zip: "10001", country: "US" },
  });
  assert.deepEqual(body.redirectUrls, {
    success: "https://shop.example/checkout/success",
    failure: "https://shop.example/checkout/failed",
    cancel: "https://shop.example/checkout/canceled",
  });
  assert.deepEqual(body.tips, { enabled: false });
  assert.ok(!JSON.stringify(body).includes("private-test"));
});

test("stock is held while the shopper pays, and the order is paid only by Clover's notice", async () => {
  const p = purchase(priced(request(several, 2)));
  const session = await open(p);
  assert.equal(session.total, p.totals.totalCents, "Clover's total matches ours");
  assert.equal(await statusOf(p.orderId), "pending");
  assert.equal(await available(several), several.stockCount! - 2);
  assert.equal((await commerce.getBook(several.slug))!.stockCount, several.stockCount! - 2);

  assert.equal(await deliver(session), "paid");
  const [row] = await query<Record<string, unknown>>("SELECT * FROM orders WHERE id = $1", [p.orderId]);
  assert.equal(row.total_cents, p.totals.totalCents);
  assert.equal(row.clover_payment_id, `PAY-${session.id}`);
  assert.equal(row.customer_name, "Test Reader");
  assert.equal(row.fulfillment_id, shipping.id);
  assert.equal((row.shipping_address as { postal_code: string }).postal_code, contact.zip);
  assert.equal((await getOrderItems(p.orderId))[0].quantity, 2);
  assert.equal(await available(several), several.stockCount! - 2, "paying takes nothing more out of stock");
});

test("20 copies of the same notice at once record one payment and one stock deduction", async () => {
  const p = purchase(priced(request(several)));
  const session = await open(p);
  assert.deepEqual(new Set(await Promise.all(Array.from({ length: 20 }, () => deliver(session)))), new Set(["paid"]));
  const [before] = await query("SELECT * FROM orders");
  await deliver(session);
  assert.deepEqual((await query("SELECT * FROM orders"))[0], before);
  assert.equal(await available(several), several.stockCount! - 1);
});

test("opening the success page never marks an order paid", async () => {
  const p = purchase(priced(request(single)));
  const session = await open(p);
  await noteReturn(p.orderId);
  const waiting = (await getOrder(p.orderId))!;
  assert.equal(waiting.status, "pending");
  assert.equal(waiting.paid_at, null);
  assert.ok(isAwaitingNotice(waiting));

  // No notice ever comes: a person checks, and the book isn't resold in the meantime.
  await makeOverdue(p.orderId);
  await settleOverdueOrders("test");
  assert.equal(await statusOf(p.orderId), "needs_review");
  assert.equal((await getOrder(p.orderId))!.paid_at, null);
  assert.match((await reasonFor(p.orderId))!, /no payment notice/);
  assert.equal(await available(single), 0);

  // It turns up after all.
  assert.equal(await deliver(session), "paid");
  assert.equal(await reasonFor(p.orderId), null);
  assert.equal(await available(single), 0);
});

test("a declined card changes nothing, and a second card on the same page pays the same order", async () => {
  const p = purchase(priced(request(single)));
  const session = await open(p);
  assert.equal(await decline(session), "pending");
  assert.equal(await decline(session), "pending");
  assert.equal(await available(single), 0);
  assert.equal(await deliver(session), "paid");
  assert.equal(await decline(session), "paid", "a decline that arrives late can't undo a payment");
  assert.equal(await orderCount(), 1);
  assert.equal(await available(single), 0);
});

test("an abandoned checkout goes back on sale once, however often it's cleaned up", async () => {
  const p = purchase(priced(request(single)));
  await open(p);
  assert.equal(await settleOverdueOrders("test"), 0, "not before its time");
  assert.equal(await available(single), 0);
  await makeOverdue(p.orderId);
  await Promise.all(Array.from({ length: 8 }, () => settleOverdueOrders("test")));
  assert.equal(await statusOf(p.orderId), "expired");
  assert.equal(await available(single), 1);
});

test("the shop page itself puts abandoned copies back on sale", async () => {
  const p = purchase(priced(request(single)));
  await open(p);
  assert.equal((await commerce.getBook(single.slug))!.availability, "out-of-stock");
  await makeOverdue(p.orderId);
  assert.equal((await commerce.getBook(single.slug))!.stockCount, 1);
});

test("a notice that arrives after the order expired takes the stock again if it's still there", async () => {
  const p = purchase(priced(request(several, 2), request(single)));
  const session = await open(p);
  await makeOverdue(p.orderId);
  await settleOverdueOrders("test");
  assert.equal(await available(several), several.stockCount);
  assert.equal(await deliver(session), "paid");
  assert.equal(await available(several), several.stockCount! - 2);
  assert.equal(await available(single), 0);
  assert.equal((await query<{ released_at: Date | null }>("SELECT released_at FROM orders"))[0].released_at, null);
});

test("if the book sold in the meantime, a late payment is held for review and stock stays right", async () => {
  const late = purchase(priced(request(several), request(single)));
  const session = await open(late);
  await makeOverdue(late.orderId);
  await settleOverdueOrders("test");
  await deliver(await open(purchase(priced(request(single)))));

  assert.equal(await deliver(session), "needs_review");
  assert.match((await reasonFor(late.orderId))!, /sold to someone else/);
  assert.ok((await getOrder(late.orderId))!.paid_at, "the shopper still gets a receipt");
  assert.equal(await available(single), 0);
  assert.equal(await available(several), several.stockCount, "all of the order's stock, or none");
  assert.equal(await deliver(session), "needs_review");
  assert.equal(await available(several), several.stockCount);
});

test("a payment and the clean-up racing each other never lose or double-count a book", async () => {
  for (let round = 0; round < 15; round++) {
    await query("TRUNCATE orders, order_items, inventory");
    const p = purchase(priced(request(single)));
    const session = await open(p);
    await makeOverdue(p.orderId);
    await Promise.all([settleOverdueOrders("test"), deliver(session), settleOverdueOrders("test"), deliver(session)]);
    assert.equal(await statusOf(p.orderId), "paid");
    assert.equal(await available(single), 0);
  }
});

test("a payment that doesn't match the order is held for review", async () => {
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ message: "Approved for 1" }, /Clover took 1 cents/],
    [{ message: "Approved" }, /couldn't be read/],
    [{ message: "Approved for $12.99" }, /couldn't be read/],
    [{ merchantId: "SOMEONEELSE00" }, /different merchant/],
  ];
  for (const [change, reason] of cases) {
    const p = purchase(priced(request(several)));
    assert.equal(await deliver(await open(p), change), "needs_review");
    assert.match((await reasonFor(p.orderId))!, reason);
    await query("TRUNCATE orders, order_items, inventory");
  }
});

test("a second, different payment for one order is flagged, not ignored", async () => {
  const p = purchase(priced(request(several)));
  const session = await open(p);
  await deliver(session);
  assert.equal(await deliver(session, { id: "PAY-OTHER" }), "needs_review");
  assert.match((await reasonFor(p.orderId))!, /second payment, PAY-OTHER/);
  assert.equal(await available(several), several.stockCount! - 1);
});

test("a payment for a session we never made touches nothing", async () => {
  const p = purchase(priced(request(several)));
  const session = await open(p);
  assert.equal(await deliver({ ...session, id: randomUUID() }), null);
  assert.equal(await recordNotice("live", readNotice(noticeBody(session))!, MERCHANT), null, "test payments can't pay live orders");
  assert.equal(await statusOf(p.orderId), "pending");
});

test("only notices signed with our secret count, over the exact bytes received", () => {
  const body = '{"status":"APPROVED",  "type":"PAYMENT"}';
  const good = sign(body);
  assert.ok(isFromClover(body, good, SECRET));
  assert.ok(isFromClover(body, good.replace(",", ", "), SECRET));
  const [, hex] = good.split("v1=");
  for (const header of [null, "", "t=1642599079", `v1=${hex}`, `t=,v1=${hex}`, `t=1642599080,v1=${hex}`, `t=1642599079,v1=${hex.slice(2)}`,
    `t=1642599079,v1=${"0".repeat(64)}`, "t=1642599079,v1=", "t=1642599079,v1=nothex", sign(body, "other-secret")]) {
    assert.equal(isFromClover(body, header, SECRET), false, String(header));
  }
  assert.equal(isFromClover(JSON.stringify(JSON.parse(body)), good, SECRET), false, "re-formatted body");
  assert.equal(isFromClover(body, sign(body, ""), ""), false, "an empty secret never matches");
});

test("notices are read whatever the capitals, and anything else is not a payment", () => {
  const expected = { approved: true, paymentId: "P1", merchantId: "M1", sessionId: "S1", amountCents: 100 };
  assert.deepEqual(readNotice('{"createdTime":1,"message":"Approved for 100","status":"APPROVED","type":"PAYMENT","id":"P1","merchantId":"M1","data":"S1"}'), expected);
  assert.deepEqual(readNotice('{"Created Time":"1","Message":"Approved for 100","Status":"Approved","Type":"Payment","Id":"P1","MerchantId":"M1","Data":"S1"}'), expected);
  assert.equal(readNotice('{"message":"Decline for 100","status":"DECLINED","type":"PAYMENT","id":"P1","merchantId":"M1","data":"S1"}')?.approved, false);
  for (const bad of ["", "null", "[]", "hello", '"x"', "{}", '{"type":"PAYMENT","status":"APPROVED"}', '{"type":"REFUND","status":"APPROVED","data":"S1"}', '{"type":"PAYMENT","status":"PENDING","data":"S1"}']) {
    assert.equal(readNotice(bad), null, bad);
  }
});

test("20 copies of one submission make one order and one payment page", async () => {
  const p = purchase(priced(request(several)));
  const results = await Promise.all(Array.from({ length: 20 }, () => startCheckout(config, p)));
  assert.ok(results.every((r) => r.status === "redirect" || r.status === "starting"), JSON.stringify(results));
  assert.equal(sessions.length, 1);
  assert.equal(await orderCount(), 1);
  assert.equal(await available(several), several.stockCount! - 1);
  await open(p);
  assert.equal(sessions.length, 1, "asking again gives the same page");
});

test("coming back with the same cart returns to the same payment page", async () => {
  const first = purchase(priced(request(single)));
  const session = await open(first);
  const again = await open(purchase(priced(request(single)), { previousOrderId: first.orderId }));
  assert.equal(again.id, session.id);
  assert.equal(await orderCount(), 1);
  await deliver(session);
  const paid = await startCheckout(config, purchase(priced(request(single)), { previousOrderId: first.orderId }));
  assert.equal(paid.status, "paid", "and to the receipt once it's paid");
});

test("changing the cart moves the held copy to the new order, even the last one", async () => {
  const first = purchase(priced(request(single)));
  const old = await open(first);
  const second = purchase(priced(request(single), request(several)), { previousOrderId: first.orderId });
  const session = await open(second);
  assert.equal(await statusOf(first.orderId), "canceled");
  assert.equal(await available(single), 0);

  await deliver(session);
  assert.equal(await deliver(old), "needs_review", "paying the old page too is flagged");
  assert.match((await reasonFor(first.orderId))!, /pay twice/);
  assert.equal(await available(single), 0);
});

test("if the changed cart turns out to be sold out, the earlier order stays as it was", async () => {
  const first = purchase(priced(request(several)));
  await open(first);
  await open(purchase(priced(request(single))));
  await assert.rejects(startCheckout(config, purchase(priced(request(several), request(single)), { previousOrderId: first.orderId })), StockError);
  assert.equal(await statusOf(first.orderId), "pending", "the earlier order is untouched");
  assert.equal(await available(several), several.stockCount! - 1);
});

test("after a declined card, trying again opens a new payment page", async () => {
  const first = purchase(priced(request(single)));
  const session = await open(first);
  await decline(session);
  const second = purchase(priced(request(single)), { previousOrderId: first.orderId });
  const next = await open(second);
  assert.notEqual(next.id, session.id);
  assert.equal(await statusOf(first.orderId), "canceled");
  assert.equal(await deliver(next), "paid");
  assert.equal(await available(single), 0);
});

test("nobody can start a new payment while the last one is unconfirmed", async () => {
  const first = purchase(priced(request(several)));
  await open(first);
  await noteReturn(first.orderId);
  const next = () => startCheckout(config, purchase(priced(request(several, 2)), { previousOrderId: first.orderId }));
  assert.equal((await next()).status, "processing");
  await makeOverdue(first.orderId);
  assert.equal((await next()).status, "processing");
  assert.equal(await orderCount(), 1);
});

test("the same cart can be bought again on purpose", async () => {
  const first = purchase(priced(request(several)));
  await deliver(await open(first));
  const second = purchase(priced(request(several)), { previousOrderId: first.orderId, again: true });
  assert.equal(await deliver(await open(second)), "paid");
  assert.equal(await available(several), several.stockCount! - 2);
});

test("an order id can't be reused for a different cart or address, or after it expired", async () => {
  const p = purchase(priced(request(several)));
  await open(p);
  const changed = purchase(priced(request(several, 2)), { orderId: p.orderId });
  assert.equal((await startCheckout(config, changed)).status, "order_changed");
  assert.equal((await startCheckout(config, { ...p, contact: { ...contact, address1: "2 Other St" } })).status, "order_changed");
  await makeOverdue(p.orderId);
  assert.equal((await startCheckout(config, p)).status, "order_changed");
  assert.equal(sessions.length, 1);
});

for (const answer of ["500", "bad-token", "hang-up", "phishing-link", "no-link"] as const) {
  test(`if Clover gives no usable payment page (${answer}), nothing stays held`, async () => {
    cloverAnswer = answer;
    const p = purchase(priced(request(single)));
    await assert.rejects(startCheckout(config, p), (err: Error) => !err.message.includes("private-test"));
    assert.equal(await statusOf(p.orderId), "failed");
    assert.equal(await available(single), 1);
    cloverAnswer = "ok";
    await deliver(await open(purchase(priced(request(single)), { previousOrderId: p.orderId })));
    assert.equal(await available(single), 0);
  });
}

test("a sold-out book is refused, nothing else in the cart is held, and Clover isn't contacted", async () => {
  await open(purchase(priced(request(single))));
  sessions = [];
  const p = purchase(priced(request(several), request(single)));
  await assert.rejects(startCheckout(config, p), (err) => err instanceof StockError && err.issues.length === 1 && err.issues[0].available === 0);
  assert.equal((await available(several)) ?? several.stockCount, several.stockCount);
  assert.equal(await getOrder(p.orderId), null);
  assert.equal(sessions.length, 0);
});

test("25 people racing for the last copy: exactly one gets a payment page", async () => {
  const results = await Promise.allSettled(Array.from({ length: 25 }, () => startCheckout(config, purchase(priced(request(single))))));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.every((r) => r.status === "fulfilled" || r.reason instanceof StockError));
  assert.equal(sessions.length, 1);
  assert.equal(await available(single), 0);
});

test("overlapping carts in opposite order never deadlock or oversell", async () => {
  const other = books.find((b) => b !== several && (b.stockCount ?? 0) >= 4)!;
  const results = await Promise.allSettled(
    Array.from({ length: 24 }, (_, i) =>
      startCheckout(config, purchase(i % 2 ? priced(request(several), request(other)) : priced(request(other), request(several))))),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, Math.min(several.stockCount!, other.stockCount!));
  assert.ok(results.every((r) => r.status === "fulfilled" || r.reason instanceof StockError));
});

test("one shopper can't hold the whole shop: 10 checkouts an hour, and nobody else is affected", async () => {
  const ip = "198.51.100.9";
  const lines = () => priced(request(several));
  let previousOrderId: string | null = null;
  for (let i = 0; i < 10; i++) {
    const p = purchase(lines(), { ip, previousOrderId, contact: { ...contact, address1: `${i} Test St` } });
    await open(p);
    previousOrderId = p.orderId;
  }
  assert.equal((await startCheckout(config, purchase(lines(), { ip }))).status, "too_many_tries");
  assert.equal(sessions.length, 10);
  await open(purchase(lines()));
});

test("tax follows where the order goes, rounds once like Clover does, and other states pay none", () => {
  const lines = [{ unitPriceCents: 1899, quantity: 2 }, { unitPriceCents: 999, quantity: 1 }];
  const rules = [{ state: "NY", percent: 8.875, taxesShipping: true }, { state: "NJ", percent: 6.625, taxesShipping: false }];
  assert.equal(orderTotals(lines, shipping, "NY", rules).taxCents, Math.round(5297 * 0.08875));
  assert.equal(orderTotals(lines, shipping, "NJ", rules).taxCents, Math.round(4797 * 0.06625));
  assert.equal(orderTotals(lines, shipping, "CA", rules).totalCents, 4797 + 500);
  // Clover's own example: 10% of $18.70 is $1.87, where rounding each line would give $1.88.
  const clover = [{ unitPriceCents: 1105, quantity: 1 }, { unitPriceCents: 765, quantity: 1 }];
  const free: FulfillmentMethod = { ...shipping, amountCents: 0 };
  assert.equal(orderTotals(clover, free, "NY", [{ state: "NY", percent: 10, taxesShipping: false }]).taxCents, 187);
  assert.equal(orderTotals([{ unitPriceCents: 5, quantity: 1 }], free, "NY", [{ state: "NY", percent: 10, taxesShipping: false }]).taxCents, 1, "half a cent rounds up");
});

test("pickup needs no address, costs nothing here and is taxed where the store is", async () => {
  const contactOnly = { ...EMPTY_CONTACT, firstName: "Test", lastName: "Reader", email: "reader@example.com" };
  const p = purchase(priced(request(several)), { method: pickup, contact: contactOnly });
  assert.ok(p.totals.taxCents > 0);
  const session = await open(p);
  assert.equal(session.body.customer.address, undefined);
  assert.equal(session.body.shoppingCart.lineItems.length, 1, "no $0.00 line");
  assert.match(session.body.shoppingCart.lineItems[0].note!, /Pickup/);
  assert.equal(await deliver(session), "paid");
  assert.equal((await getOrder(p.orderId))!.shipping_address, null);
});

test("local delivery only reaches its own ZIP codes", async () => {
  assert.ok(deliversTo(delivery, "10001"));
  assert.ok(deliversTo(delivery, " 10001-1234 "));
  assert.equal(deliversTo(delivery, "10002"), false);
  assert.ok(deliversTo(shipping, "99999"));
  assert.equal(await deliver(await open(purchase(priced(request(several)), { method: delivery }))), "paid");
});

test("a cart is priced from the weights the store saved, and a correction changes the price at once", async () => {
  const cart = priced(request(several));
  const shippingFor = async (lines = cart) =>
    (await quoteCart(config, lines)).methods.flatMap((m) => (m.kind === "shipping" ? [[m.id, m.amountCents]] : []));
  assert.deepEqual(await shippingFor(), [], "not weighed yet");
  await saveMeasured(several.isbn!, { weightOz: 15, mediaMail: true });
  assert.deepEqual(await shippingFor(), [["test-media", 439], ["test-ground", 1200]]);
  // An import can't undo what the store typed, even one marked as checked.
  const imported = { weightOz: 1, mediaMail: false, source: "Publisher", verified: true };
  assert.deepEqual(await shippingFor([{ ...cart[0], imported }]), [["test-media", 439], ["test-ground", 1200]]);
  await saveMeasured(several.isbn!, { weightOz: 30.25, lengthIn: 9.25, widthIn: 6, heightIn: 1.5, mediaMail: false });
  assert.deepEqual(await shippingFor(), [["test-ground", 1200]]);
  assert.deepEqual((await readMeasured([several.isbn!])).get(several.isbn!), { weightOz: 30.25, lengthIn: 9.25, widthIn: 6, heightIn: 1.5, mediaMail: false });
  await saveMeasured(several.isbn!, {});
  assert.deepEqual(await shippingFor(), [], "cleared");
  assert.equal((await readMeasured()).size, 1, "one row per product");
});

test("a paid order keeps its charges and parcel, goes to Pirate Ship, and can be marked shipped", async () => {
  const p = purchase(priced(request(several, 2)), { contact: { ...contact, firstName: "=Test", lastName: 'O"Reader', zip: "01001" } });
  const unpaid = purchase(priced(request(single)));
  const session = await open(p);
  await open(unpaid);
  const reference = async (orderId: string) => (await getOrder(orderId))!.reference;
  assert.deepEqual(await listOwnerOrders("test"), [], "unpaid orders stay out");
  assert.equal(await updateFulfillment("test", await reference(unpaid.orderId), { status: "done", trackingNumber: null, packedOz: null }), false);

  assert.equal(await deliver(session), "paid");
  const ref = await reference(p.orderId);
  const [order] = await listOwnerOrders("test");
  assert.equal(order.reference, ref);
  assert.deepEqual([order.fulfillment_kind, order.shipping_service, order.fulfillment_status], ["shipping", "ground-advantage", "to_pack"]);
  assert.deepEqual([order.subtotal_cents, order.shipping_cents, order.tax_cents, order.total_cents],
    [p.totals.subtotalCents, 500, p.totals.taxCents, p.totals.totalCents]);
  assert.deepEqual(order.parcel, shipping.kind === "shipping" && shipping.parcel);
  assert.deepEqual(order.items.map((i) => [i.sku, i.quantity]), [[several.isbn, 2]]);

  const csv = () => listOwnerOrders("test").then(pirateShipCsv);
  const [header, row, end] = (await csv()).split("\r\n");
  assert.match(header, /^"Name","Address","Address Line 2","City","State","Zipcode","Country","Email","Order ID","Weight \(oz\)"/);
  assert.ok(row.startsWith(`"'=Test O""Reader","1 Test St","","Testville","NY","01001","US","reader@example.com","${ref}","14","12","10","2","2 x `), row);
  assert.equal(end, "");

  assert.ok(await updateFulfillment("test", ref, { status: "to_pack", trackingNumber: null, packedOz: 15.5 }));
  assert.match(await csv(), /"15\.5","12","10","2"/, "the scale beats the estimate");
  assert.equal(await updateFulfillment("live", ref, { status: "done", trackingNumber: null, packedOz: null }), false, "test and live never mix");
  assert.ok(await updateFulfillment("test", ref, { status: "done", trackingNumber: "9400100000000000000000", packedOz: 15.5 }));
  const [shipped] = await listOwnerOrders("test");
  assert.deepEqual([shipped.fulfillment_status, shipped.tracking_number, shipped.packed_oz], ["done", "9400100000000000000000", "15.50"]);
  assert.ok(shipped.fulfilled_at);
  assert.equal((await csv()).split("\r\n").length, 2, "only the header is left");
});

test("the owner pages need a long code and a database, and a sign-in ends by itself", () => {
  const code = "a-long-made-up-owner-code";
  const saved = env.OWNER_CODE;
  try {
    for (const bad of [undefined, "", "too-short"]) {
      if (bad === undefined) delete env.OWNER_CODE;
      else env.OWNER_CODE = bad;
      assert.equal(ownerCode(), null);
    }
    env.OWNER_CODE = code;
    assert.equal(ownerCode(), code);
  } finally {
    if (saved === undefined) delete env.OWNER_CODE;
    else env.OWNER_CODE = saved;
  }
  const now = Date.now();
  const pass = ownerPass(code, now + 1000);
  assert.ok(ownerPassValid(code, pass, now));
  assert.ok(!pass.includes(code));
  assert.equal(ownerPassValid(code, pass, now + 1000), false, "expired");
  assert.equal(ownerPassValid(code, pass.replace(/^\d+/, String(now + 9e9)), now), false, "a longer end time isn't signed");
  assert.equal(ownerPassValid("another-long-owner-code", pass, now), false, "the code changed");
  assert.equal(ownerPassValid(null, pass, now), false);
  for (const junk of [undefined, "", ".", "a.b.c", `${pass}.x`]) assert.equal(ownerPassValid(code, junk, now), false);
});

test("without a tax rate in the test merchant, sandbox orders are sent without tax", async () => {
  const saved = env.CLOVER_TEST_TAX_RATE_ID;
  const savedConfig = config;
  try {
    env.CLOVER_TEST_TAX_RATE_ID = "";
    config = getCheckoutConfig()!;
    const session = await open(purchase(priced(request(several))));
    assert.ok(session.body.shoppingCart.lineItems.every((i) => !i.taxRates));
    assert.equal(await deliver(session), "paid");
  } finally {
    env.CLOVER_TEST_TAX_RATE_ID = saved;
    config = savedConfig;
  }
});

test("a higher catalog count is a restock; a lower one is ignored", async () => {
  const [line] = priced(request(several));
  const buy = (received: number) => open(purchase([{ ...line, received }]));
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

test("the server checks contact details again, and only keeps what the order needs", () => {
  assert.deepEqual(parseContact({ ...contact, firstName: "  Test " }, true), contact);
  assert.deepEqual(parseContact(contact, false), { ...EMPTY_CONTACT, firstName: "Test", lastName: "Reader", email: "reader@example.com" });
  for (const bad of [null, {}, { ...contact, email: "nope" }, { ...contact, state: "ZZ" }, { ...contact, state: "toString" }, { ...contact, zip: "123" }, { ...contact, city: 5 }, { ...contact, lastName: "" }, { ...contact, firstName: "x".repeat(201) }]) {
    assert.equal(parseContact(bad, true), null);
  }
});

test("details from an unfinished order fill the form without counting as a change", async () => {
  const first = purchase(priced(request(single)), { contact: { ...contact, firstName: "Mary Ann", lastName: "Smith" } });
  const session = await open(first);
  const refilled = contactFromOrder((await getOrder(first.orderId))!);
  assert.deepEqual(parseContact(refilled, true), refilled);
  const again = await open(purchase(priced(request(single)), { contact: refilled, previousOrderId: first.orderId }));
  assert.equal(again.id, session.id);
});

test("checkout stays closed until every setting is right, and live payments need their own switch", () => {
  const saved = { ...env };
  try {
    env.VERCEL_ENV = "production";
    assert.equal(getCheckoutConfig(), null, "sandbox in production");
    env.CLOVER_ENVIRONMENT = "production";
    assert.ok(missingCheckoutSettings().includes("CLOVER_LIVE_PAYMENTS"));
    env.CLOVER_LIVE_PAYMENTS = "on";
    if (FULFILLMENT.length === 0) {
      assert.match(missingCheckoutSettings().join(), /shipping, pickup or delivery.*sales tax/);
      assert.equal(getCheckoutConfig(), null, "live needs approved fulfillment and tax");
    }
    env.VERCEL_ENV = "preview";
    assert.equal(getCheckoutConfig(), null, "live tokens on a preview");
    env.CLOVER_ENVIRONMENT = "sandbox";
    assert.equal(getCheckoutConfig()?.mode, "test");
    env.VERCEL = "1";
    assert.equal(getCheckoutConfig()?.apiBase, "https://apisandbox.dev.clover.com", "the test stand-in is ignored on Vercel");
    env.CLOVER_WEBHOOK_SECRET = env.CLOVER_PRIVATE_TOKEN;
    assert.equal(getCheckoutConfig(), null, "the signing secret and the token are different things");
    env.CLOVER_WEBHOOK_SECRET = "";
    assert.equal(getCheckoutConfig(), null, "no payments without a way to confirm them");
    assert.equal(getWebhookConfig(), null);
    for (const name of ["CLOVER_ENVIRONMENT", "CLOVER_MERCHANT_ID", "CLOVER_PRIVATE_TOKEN", "DATABASE_URL", "POSTGRES_URL"]) env[name] = "";
    assert.deepEqual(missingCheckoutSettings(), ["CLOVER_ENVIRONMENT", "CLOVER_MERCHANT_ID", "CLOVER_PRIVATE_TOKEN", "CLOVER_WEBHOOK_SECRET", "DATABASE_URL"]);
  } finally {
    for (const name of ["VERCEL", "VERCEL_ENV", "POSTGRES_URL", "CLOVER_LIVE_PAYMENTS"]) delete env[name];
    Object.assign(env, saved);
  }
});

test("a private test needs its own long code, and the code works only while the test is on", () => {
  const saved = { ...env };
  const code = "a-long-private-code";
  try {
    Object.assign(env, { VERCEL_ENV: "production", CLOVER_ENVIRONMENT: "production", CHECKOUT_TEST_CODE: code });
    assert.equal(testerCode(), null, "a code alone opens nothing");
    assert.ok(missingCheckoutSettings().includes("CLOVER_LIVE_PAYMENTS"));
    env.CLOVER_LIVE_PAYMENTS = "testers";
    assert.equal(testerCode(), code);
    assert.ok(!missingCheckoutSettings().some((name) => /LIVE_PAYMENTS|TEST_CODE/.test(name)));
    for (const weak of ["", "fifteen-letters"]) {
      env.CHECKOUT_TEST_CODE = weak;
      assert.equal(testerCode(), null);
      assert.match(missingCheckoutSettings().join(), /CHECKOUT_TEST_CODE/);
      assert.equal(getCheckoutConfig(), null);
    }
    env.CHECKOUT_TEST_CODE = code;
    env.CLOVER_LIVE_PAYMENTS = "on";
    assert.equal(testerCode(), null, "open to everyone, so the code means nothing");
  } finally {
    for (const name of ["VERCEL_ENV", "CLOVER_LIVE_PAYMENTS", "CHECKOUT_TEST_CODE"]) delete env[name];
    Object.assign(env, saved);
  }

  assert.ok(passMatches(code, testerPass(code)));
  for (const pass of [undefined, "", code, testerPass("another-private-code"), testerPass(code).slice(1)]) {
    assert.equal(passMatches(code, pass), false);
  }
  assert.equal(passMatches(null, testerPass(code)), false, "an old pass dies with the test");
  assert.equal(config.testersOnly, false, "the sandbox needs no code");
});

test("a database from an earlier version keeps its orders and takes new ones", async () => {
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

    assert.equal(await deliver(await open(purchase(priced(request(several))))), "paid");
    await settleOverdueOrders("test");
    const { rows } = await db.query("SELECT id, status, stripe_session_id, total_cents FROM orders WHERE reference LIKE 'OTP-OLD%' ORDER BY reference");
    assert.deepEqual(rows, [
      { id: paid, status: "paid", stripe_session_id: "cs_test_old", total_cents: 2399 },
      { id: waiting, status: "pending", stripe_session_id: "cs_test_wait", total_cents: null },
    ]);
  } finally {
    await db.end();
    await query("DROP TABLE order_items, orders");
    await closeDatabase();
  }
});
