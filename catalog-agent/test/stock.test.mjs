// Keeping counts right alongside the live store: orders counted before the agent existed, one order arriving
// in several forms, counts the store won't lower, drafts that only need a price, and proof of publishing.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sandbox, installNetworkMocks, FX, line, orderDoc, screenshot, REPO } from "./helpers.mjs";
import { gitPublisher } from "../src/publish/git.mjs";

before(() => installNetworkMocks());

const csv = (rows) => Buffer.from(rows.map((r) => r.join(",")).join("\n"));
const stock = JSON.parse(await readFile(path.join(REPO, "catalog-agent", "config.json"), "utf8")).stock;
const HEAD = ["Order Number", "Order Date", "ISBN", "Title", "Qty Shipped"];
const LION = [FX.lionPb, "The Lion Women of Tehran"];
const DRAFT = "9781335993953"; // All Signs Point to Malibu: 5 delivered, paperback, no price yet
const real = async (fn) => { const sb = await sandbox(); sb.config.stock = stock; try { await fn(sb); } finally { await sb.cleanup(); } };
const lion = (r) => r.isbn === FX.lionPb;
const count = async (sb) => (await sb.branchBooks()).find(lion).stockCount;

test("a past order uploaded again adds nothing, even if someone approves it", () => real(async (sb) => {
  for (const n of stock.countedOrders) await sb.put(`${n}.csv`, csv([HEAD, [n, "2026-11-01", ...LION, 2]]));
  await sb.run();
  const rows = (await sb.rows()).filter(lion);
  assert.equal(rows.length, stock.countedOrders.length);
  assert.ok(rows.every((r) => r.status === "No change needed" && /already counted/.test(r.needs)));
  for (const r of rows) await sb.edit((x) => x.ref === r.ref, { decision: "Approve" });
  await sb.run();
  assert.equal(await count(sb), 3);
}));

test("an old, undated or unclear order waits for a person; typing a count adds exactly that", () => real(async (sb) => {
  await sb.put("old.csv", csv([HEAD, ["OLDORDER77", "2026-12-30", ...LION, 2]]));
  await sb.put("undated.csv", csv([["ISBN", "Title", "Qty Shipped"], [...LION, 2]]));
  await sb.put("held.csv", csv([HEAD, [stock.heldOrders[0], "2026-10-19", ...LION, 2]]));
  await sb.run();
  const rows = (await sb.rows()).filter(lion);
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.status, "Needs information");
    assert.equal(r.copies, "");
    await sb.edit((x) => x.ref === r.ref, { decision: "Approve" });
  }
  await sb.run();
  assert.equal(await count(sb), 3, "approving without a count adds nothing");
  await sb.edit((r) => lion(r) && /last full count/.test(r.needs), { copies: "4", decision: "Approve" });
  await sb.run();
  assert.equal(await count(sb), 7);
}));

test("a new order is a normal restock, and the spreadsheet, screenshot and a second order in one file stay apart", () => real(async (sb) => {
  const shot = await screenshot(41);
  sb.ai.register(shot, orderDoc("NEWORDER01", [line({ title: LION[1], isbn: FX.lionPb, qtyShipped: 2, lineStatus: "shipped" })], { orderDate: "January 5, 2027" }));
  await sb.put("a-export.csv", csv([HEAD, ["NEWORDER01", "2027-01-05", ...LION, 2], ["NEWORDER02", "2027-01-09", ...LION, 1]]));
  await sb.put("b-shot.png", shot);
  await sb.run();
  const rows = (await sb.rows()).filter(lion);
  assert.deepEqual(rows.map((r) => r.action).sort(), ["Add 1 copy", "Add 2 copies"]);
  for (const r of rows) { assert.equal(r.status, "Ready for review"); await sb.edit((x) => x.ref === r.ref, { decision: "Approve" }); }
  await sb.run();
  assert.equal(await count(sb), 6);
}));

test("the same delivery under two different numbers is pointed out", () => real(async (sb) => {
  await sb.put("a-order.csv", csv([HEAD, ["NEWORDER01", "2027-01-05", ...LION, 2]]));
  await sb.put("b-invoice.csv", csv([HEAD, ["INV-993311", "2027-01-06", ...LION, 2]]));
  await sb.run();
  assert.equal((await sb.rows()).filter((r) => lion(r) && /same book and the same number of copies/.test(r.needs)).length, 1);
}));

test("a delivered draft only needs a price: it goes in the shop with its count unchanged", () => real(async (sb) => {
  await sb.put("past.csv", csv([HEAD, [stock.countedOrders[0], "2026-11-01", DRAFT, "All Signs Point to Malibu", 5]]));
  await sb.run();
  const row = await sb.row((r) => r.isbn === DRAFT);
  assert.equal(row.status, "Needs information");
  assert.match(row.needs, /^Your selling price/);
  await sb.edit((r) => r.isbn === DRAFT, { price: "16.99", decision: "Approve" });
  await sb.run();
  const book = (await sb.branchBooks()).find((b) => b.isbn === DRAFT);
  assert.deepEqual([book.status, book.stockCount, book.binding, book.formats], ["published", 5, undefined, [{ id: "paperback", label: "Paperback", priceCents: 1699 }]]);
}));

test("a correction that lowers a count is never applied; it's handed to Noah", () => real(async (sb) => {
  const v1 = await screenshot(51), v2 = await screenshot(52);
  const doc = (q) => orderDoc("NEWORDER09", [line({ title: LION[1], isbn: FX.lionPb, qtyShipped: q, lineStatus: "shipped" })], { orderDate: "2027-01-05" });
  sb.ai.register(v1, doc(3)); sb.ai.register(v2, doc(2));
  await sb.put("v1.png", v1);
  await sb.run();
  await sb.edit(lion, { decision: "Approve" });
  await sb.run();
  await sb.publisher.merge();
  await sb.run();
  await sb.put("v2.png", v2);
  await sb.run();
  const fix = (r) => lion(r) && r.status === "Needs information";
  assert.match((await sb.row(fix)).needs, /1 too many was counted/);
  await sb.edit(fix, { decision: "Approve" });
  await sb.run();
  assert.equal(await count(sb), 6);
}));

test("'Published' needs the live site itself to list the change", async () => {
  const site = { changes: [{ changeId: "chg_1", bookId: "b" }], find: () => ({ title: "A & B", slug: "a-b", status: "published" }) };
  const check = (ids, html) => gitPublisher({ repoDir: ".", repo: "o/r", liveUrl: "https://live.example.invalid", fetchFn: async (u) => (String(u).endsWith(".json") ? (ids ? new Response(JSON.stringify(ids)) : new Response("", { status: 404 })) : new Response(html)) }).verifyLive({ merged: { changeId: "chg_1" } }, site);
  assert.equal((await check(null, "A &amp; B")).ok, false);
  assert.match((await check(["chg_0"], "A &amp; B")).note, /Waiting for Noah/);
  assert.equal((await check(["chg_1"], "something else")).ok, false);
  assert.equal((await check(["chg_1"], "A &amp; B")).ok, true);
});
