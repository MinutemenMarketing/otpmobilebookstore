import assert from "node:assert/strict";
import { test } from "node:test";
import { books } from "@/lib/catalog";
import { FULFILLMENT, PACKAGES, quoteMethods, TEST_FULFILLMENT, TEST_PACKAGES, type FulfillmentRule } from "@/lib/checkout/fulfillment";
import { combine } from "@/lib/checkout/measurements";
import { billedOz, MEDIA_MAIL_RATES, packParcel, parseWeight, postageFor, type ParcelItem, type ShippingRule } from "@/lib/checkout/shipping";
import { sellableProducts } from "@/lib/owner/products";
import type { Measurements } from "@/lib/types";

const item = (measurements: Measurements, quantity = 1, title = "A book"): ParcelItem => ({ title, quantity, measurements });
const book = (weightOz: number, quantity = 1) => item({ weightOz, mediaMail: true }, quantity);
const shirt = (weightOz?: number) => item({ weightOz }, 1, "A shirt");
const quote = (...items: ParcelItem[]) => quoteMethods(TEST_FULFILLMENT, TEST_PACKAGES, items);
const prices = (...items: ParcelItem[]) => Object.fromEntries(quote(...items).methods.map((m) => [m.id, m.amountCents]));
const [media, ground] = TEST_FULFILLMENT as ShippingRule[];

test("nothing about shipping is switched on until the store approves it", () => {
  assert.deepEqual(FULFILLMENT, []);
  assert.deepEqual(PACKAGES, []);
  assert.deepEqual(quoteMethods(FULFILLMENT, PACKAGES, [book(10)]), { methods: [], shippingProblem: null });
});

test("postage counts the packaging and every copy", () => {
  // 15 oz book + 1 oz mailer = exactly a pound. One more hundredth is a second pound.
  assert.equal(prices(book(15))["test-media"], 439);
  assert.equal(prices(book(15.01))["test-media"], 513);
  // Two fit the mailer. Three need the box, which weighs 8 oz.
  assert.equal(packParcel([book(10, 2)], TEST_PACKAGES)!.weightOz, 21);
  assert.deepEqual(packParcel([book(10, 3)], TEST_PACKAGES), {
    packageName: "Sample box", packageKind: "box", weightOz: 38, lengthIn: 12, widthIn: 10, heightIn: 8,
  });
  assert.equal(packParcel([book(15.9), book(0.1)], TEST_PACKAGES)!.weightOz, 17, "no rounding dust");
});

test("the parcel is as big as the package, not the book", () => {
  const parcel = packParcel([item({ weightOz: 10, lengthIn: 8, widthIn: 5, heightIn: 1 })], TEST_PACKAGES)!;
  assert.deepEqual([parcel.lengthIn, parcel.widthIn, parcel.heightIn], [12, 10, 2]);
});

test("a measured book that doesn't fit the mailer gets the box, whichever way its sides were typed", () => {
  const thick = { weightOz: 10, lengthIn: 3, widthIn: 9, heightIn: 6 };
  assert.equal(packParcel([item(thick)], TEST_PACKAGES)!.packageName, "Sample box");
  assert.equal(packParcel([item({ ...thick, lengthIn: 13 })], TEST_PACKAGES), null);
  // Each fits alone, together they're more than the mailer holds.
  const half = { weightOz: 10, lengthIn: 11, widthIn: 9, heightIn: 1.5 };
  assert.equal(packParcel([item(half)], TEST_PACKAGES)!.packageName, "Sample mailer");
  assert.equal(packParcel([item(half, 2)], TEST_PACKAGES)!.packageName, "Sample box");
});

test("one shirt or unchecked book takes Media Mail away from the whole cart", () => {
  assert.deepEqual(Object.keys(prices(book(10))), ["test-media", "test-ground", "test-pickup", "test-delivery"]);
  assert.deepEqual(Object.keys(prices(book(10), shirt(6))), ["test-ground", "test-pickup", "test-delivery"]);
  assert.equal(prices(item({ weightOz: 10 }))["test-media"], undefined);
  assert.equal(prices(item({ weightOz: 10, mediaMail: false }))["test-media"], undefined);
});

test("a missing weight stops shipping and says which item, and never becomes $0.00", () => {
  const alone = quote(shirt());
  assert.deepEqual(alone.methods.map((m) => m.kind), ["pickup", "delivery"]);
  assert.equal(alone.shippingProblem, "We can't ship A shirt yet.");
  const mixed = quote(book(10), shirt());
  assert.ok(mixed.methods.every((m) => m.kind !== "shipping"));
  assert.equal(mixed.shippingProblem, "We can't ship A shirt yet. Take it out of your cart to ship the rest.");
});

test("too many, too heavy or without a price: no shipping, with a reason", () => {
  assert.match(quote(book(10, 9)).shippingProblem!, /too big for one package/);
  // 508 oz packed is past the last price in both lists.
  assert.match(quote(book(500)).shippingProblem!, /too heavy/);
  const mediaOnly: FulfillmentRule[] = [media];
  assert.equal(quoteMethods(mediaOnly, TEST_PACKAGES, [shirt(6)]).shippingProblem, "We can't ship A shirt yet.");
  assert.equal(quoteMethods([{ ...ground, rates: [{ upToOz: 999, cents: 0 }] }], TEST_PACKAGES, [book(10)]).methods.length, 0, "a $0 rate is a mistake");
  assert.equal(quoteMethods([ground], [], [book(10)]).methods.length, 0, "no packages");
});

test("Media Mail is charged by the whole pound, as in USPS Notice 123", () => {
  assert.deepEqual(MEDIA_MAIL_RATES[0], { upToOz: 16, cents: 439 });
  assert.deepEqual(MEDIA_MAIL_RATES[4], { upToOz: 80, cents: 734 });
  assert.deepEqual(MEDIA_MAIL_RATES[19], { upToOz: 320, cents: 1839 });
  for (const [i, rate] of MEDIA_MAIL_RATES.entries()) assert.ok(!i || rate.cents > MEDIA_MAIL_RATES[i - 1].cents);
});

test("a big light box costs more by Ground Advantage, and USPS's size and weight limits hold", () => {
  const parcel = { packageName: "Big box", packageKind: "box" as const, weightOz: 32, lengthIn: 14, widthIn: 14, heightIn: 14 };
  assert.equal(billedOz("ground-advantage", parcel), 20 * 16); // 2744 cubic inches / 139 = 19.7
  assert.equal(billedOz("media-mail", parcel), 32);
  assert.equal(billedOz("ground-advantage", { ...parcel, lengthIn: 12, widthIn: 12, heightIn: 12 }), 32, "exactly a cubic foot");
  const any: ShippingRule = { ...media, rates: [{ upToOz: 5000, cents: 1 }] };
  assert.equal(postageFor(any, { ...parcel, weightOz: 1121 }), null);
  assert.equal(postageFor(any, { ...parcel, lengthIn: 60 }), null); // 60 + 2 * 28 = 116 inches
});

test("weights can be typed the way a scale shows them", () => {
  for (const [typed, oz] of [["20", 20], ["20 oz", 20], ["1 lb 4 oz", 20], ["1lb, 4", 20], ["1.25 lbs", 20], ["567 g", 20], [" .5 OZ ", 0.5], ["2 pounds", 32]] as const) {
    assert.equal(parseWeight(typed), oz, typed);
  }
  for (const typed of ["", "0", "-5", "abc", "1 lb 4 oz 3", "1e3", "5 kg", "4 oz 1 lb", "71 lb", "999999"]) assert.equal(parseWeight(typed), null, typed);
});

test("the store's own number wins, and an unchecked import never counts", () => {
  const imported = { weightOz: 12, lengthIn: 9, widthIn: 6, heightIn: 1, source: "Publisher", verified: false };
  assert.equal(combine(undefined, imported).weightOz, undefined);
  assert.equal(combine(undefined, { ...imported, verified: true }).weightOz, 12);
  assert.deepEqual(combine({ weightOz: 14.2, mediaMail: false }, { ...imported, verified: true, mediaMail: true }), {
    weightOz: 14.2, lengthIn: 9, widthIn: 6, heightIn: 1, mediaMail: false,
  });
});

test("every published book and shirt size can be weighed, and only real books suggest Media Mail", () => {
  const products = sellableProducts();
  const skus = new Set(products.map((p) => p.sku));
  assert.equal(skus.size, products.length);
  for (const b of books.filter((x) => x.status === "published")) assert.ok(skus.has(b.isbn!), b.title);
  assert.ok(products.filter((p) => !p.isBook).every((p) => !p.suggestMediaMail));
  const suggested = (title: string) => products.find((p) => p.title.startsWith(title))!.suggestMediaMail;
  assert.equal(suggested("The Lion Women of Tehran"), true, "no page count on file");
  assert.equal(suggested("Reading Journal"), false);
  assert.equal(suggested("A Court of Thorns and Roses Coloring Book"), false);
});
