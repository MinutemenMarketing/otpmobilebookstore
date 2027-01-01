import assert from "node:assert/strict";
import { test } from "node:test";
import { apparel, books } from "../lib/catalog";
import { shuffleShelf } from "../lib/shelf";
import type { Book } from "../lib/types";

const published = books.filter((book) => book.status === "published");
const seeds = Array.from({ length: 200 }, (_, i) => Math.imul(i + 1, 0x9e3779b1) >>> 0);
const slugs = (list: Book[]) => list.map((book) => book.slug);
const soldOut = (book: Book): Book => ({ ...book, stockCount: 0, availability: "out-of-stock" });

test("the same seed gives the same shelf and other seeds give other shelves", () => {
  assert.deepEqual(shuffleShelf(published, 7), shuffleShelf(published, 7));
  assert.deepEqual(slugs(shuffleShelf([...published].reverse(), 7).books), slugs(shuffleShelf(published, 7).books));

  assert.equal(new Set(seeds.map((seed) => slugs(shuffleShelf(published, seed).books).join())).size, seeds.length);
  const heroes = new Set(seeds.map((seed) => shuffleShelf(published, seed).featured[0].slug));
  assert.ok(heroes.size > 90, `only ${heroes.size} different featured books in ${seeds.length} visits`);
});

test("the shelf holds every published book once and no drafts", () => {
  const shelf = shuffleShelf([...books, ...books], 7);
  assert.deepEqual(slugs(shelf.books).sort(), slugs(published).sort());
});

test("sold-out books go last and are never featured", () => {
  const stocked = published.map((book, i) => (i % 3 ? soldOut(book) : book));
  const available = stocked.filter((book) => book.availability !== "out-of-stock").length;
  for (const seed of seeds) {
    const shelf = shuffleShelf(stocked, seed);
    assert.ok(shelf.featured.every((book) => book.availability !== "out-of-stock"));
    assert.ok(shelf.books.slice(0, available).every((book) => book.availability !== "out-of-stock"));
    assert.ok(shelf.books.slice(available).every((book) => book.availability === "out-of-stock"));
  }
  assert.deepEqual(shuffleShelf(published.map(soldOut), 7).featured, []);
});

test("every available book is featured once before any repeats, starting far from the top rows", () => {
  const stocked = [...published.slice(0, 3).map(soldOut), ...published.slice(3)];
  for (const seed of seeds) {
    const shelf = shuffleShelf([...stocked, ...stocked], seed);
    assert.deepEqual(slugs(shelf.featured).sort(), slugs(published.slice(3)).sort());
    const top = new Set(slugs(shelf.books.slice(0, 20)));
    assert.ok(shelf.featured.slice(0, 150).every((book) => !top.has(book.slug)));
  }
});

test("a book selling out moves to the end and leaves the rest in place", () => {
  const before = slugs(shuffleShelf(published, 7).books);
  const gone = before[10];
  const after = slugs(shuffleShelf(published.map((b) => (b.slug === gone ? soldOut(b) : b)), 7).books);
  assert.deepEqual(after, [...before.filter((slug) => slug !== gone), gone]);
});

test("no book or merch text has an em dash", () => {
  const withDash = [...books, ...apparel].filter((item) => JSON.stringify(item).includes("\u2014"));
  assert.deepEqual(withDash.map((item) => item.slug), []);
});
