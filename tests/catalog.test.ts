import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { books } from "../lib/catalog";
import { commerce } from "../lib/commerce";

const published = books.filter((book) => book.status === "published");
const drafts = books.filter((book) => book.status === "review");

function isValidIsbn13(isbn: string) {
  if (!/^97[89]\d{10}$/.test(isbn)) return false;
  const sum = [...isbn].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

test("every book has its own valid ISBN and its own page address", () => {
  const invalid = books.filter((book) => book.isbn && !isValidIsbn13(book.isbn));
  assert.deepEqual(invalid.map((book) => book.title), []);

  const isbns = books.flatMap((book) => book.isbn ?? []);
  assert.equal(new Set(isbns).size, isbns.length);
  assert.equal(new Set(books.map((book) => book.slug)).size, books.length);
});

test("a book in the shop has a price, a count and a cover file", () => {
  for (const book of published) {
    assert.ok(book.formats.length > 0, `${book.title} has no format`);
    assert.ok(
      book.formats.every((f) => Number.isInteger(f.priceCents) && f.priceCents > 0),
      `${book.title} has no price`,
    );
    assert.ok(Number.isInteger(book.stockCount), `${book.title} has no stock count`);
    assert.ok(book.cover, `${book.title} has no cover`);
    assert.ok(existsSync(path.join("public", book.cover.src)), `${book.cover.src} is missing`);
  }
});

test("a draft has no price and the shop can't reach it", async () => {
  const shop = new Set((await commerce.listBooks()).map((book) => book.slug));
  for (const book of drafts) {
    assert.deepEqual(book.formats, [], `${book.title} is a draft with a price`);
    assert.ok(!shop.has(book.slug), `${book.title} is a draft in the shop`);
    assert.ok(!(await commerce.getBook(book.slug)), `${book.title} is a draft with a page`);
  }
});
