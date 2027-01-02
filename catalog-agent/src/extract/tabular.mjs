// Deterministic extraction for CSV / XLSX / Google-Sheet exports / simple text lists.
import { finalizeLine } from "./lines.mjs";
import { normalizeIsbn } from "../isbn.mjs";

export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  const s = text.replace(/^﻿/, "");
  const delim = (s.split("\n")[0].match(/\t/g) || []).length > (s.split("\n")[0].match(/,/g) || []).length ? "\t" : ",";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

// Header -> field. Order matters: more specific patterns first. "price" alone is ambiguous
// (often supplier cost), so it maps to unitCost and is never used as a selling price.
const HEADER_RULES = [
  ["isbn", /^(isbn|isbn ?-?1[03]|ean|ean ?13|upc|isbn\/ean|product code isbn)$/],
  ["orderNumber", /^(order|po|invoice) ?(#|no|num|number|id)$|^purchase order( number)?$/],
  ["orderDate", /^(order|invoice|ship|shipped|placed|delivery) ?(date|on)$|^date$|^order placed( at)?$/],
  ["supplier", /^(supplier|vendor|brand|brand name|publisher\/supplier)$/],
  ["sku", /(sku|item ?#|item no|item number|supplier code|product id|catalog ?#)/],
  ["title", /^(title|book title|product|product name|item|item name|description|name)$/],
  ["author", /(author|contributor|writer)/],
  ["format", /(format|binding|type|edition type|cover)/],
  ["edition", /^edition$/],
  ["qtyReceived", /(qty|quantity).*(received|rec'?d)|received/],
  ["qtyShipped", /(qty|quantity).*(ship|fill)|shipped|filled/],
  ["qtyOrdered", /(qty|quantity).*(order|req)|ordered|^qty$|^quantity$|^units?$|^count$|copies/],
  ["sellingPrice", /(selling price|sell price|my price|your price|our price|retail price \(ours\)|store price)/],
  ["suggestedRetail", /(msrp|srp|list price|retail|cover price|suggested|^list$|pub price)/],
  ["unitCost", /(cost|net|unit price|your cost|wholesale|^price$|each|discounted|amount)/],
  ["lineStatus", /(status|state)/],
];

export function mapHeaders(headerRow) {
  const map = {};
  headerRow.forEach((h, idx) => {
    const key = String(h || "").toLowerCase().replace(/[_.]/g, " ").replace(/\s+/g, " ").trim();
    if (!key) return;
    for (const [field, re] of HEADER_RULES) {
      if (re.test(key) && map[field] === undefined) { map[field] = idx; return; }
    }
  });
  return map;
}

function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const m = mapHeaders(rows[i]);
    if ((m.isbn !== undefined || m.title !== undefined) && Object.keys(m).length >= 2) return { index: i, map: m };
  }
  return null;
}

/** rows: array of arrays (first non-empty header-like row is detected). */
export function linesFromRows(rows, sheetLabel = "row") {
  const header = findHeaderRow(rows);
  if (!header) return { lines: [], problems: ["no-recognizable-columns"] };
  const lines = [];
  for (let r = header.index + 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (f) => (header.map[f] === undefined ? null : row[header.map[f]]);
    const raw = {
      isbn: get("isbn"), sku: get("sku"), title: get("title"), author: get("author"),
      format: get("format"), edition: get("edition"),
      qtyOrdered: get("qtyOrdered"), qtyShipped: get("qtyShipped"), qtyReceived: get("qtyReceived"),
      unitCost: get("unitCost"), suggestedRetail: get("suggestedRetail"), sellingPrice: get("sellingPrice"),
      lineStatus: get("lineStatus"),
    };
    if (!raw.title && !raw.isbn) continue;
    // A UPC/EAN column sometimes carries a non-ISBN code: finalizeLine flags it instead of trusting it.
    const text = (f) => String(get(f) instanceof Date ? get(f).toISOString().slice(0, 10) : get(f) ?? "").trim().slice(0, 60) || null;
    // One export can hold several orders, so the order belongs to the row, not the file.
    lines.push({ ...finalizeLine(raw, { label: `${sheetLabel} ${r + 1}` }), orderNumber: text("orderNumber"), orderDate: text("orderDate"), supplier: text("supplier") });
  }
  return { lines, problems: [] };
}

const QTY_PATTERNS = [/\bx\s?(\d{1,3})\b/i, /\b(\d{1,3})\s?x\b/i, /\bqty:?\s*(\d{1,3})\b/i, /\((\d{1,3})\)\s*$/, /\b(\d{1,3})\s+(?:copies|copy|cps)\b/i];

/** Plain text list, one book per line: "9781668036594 The Lion Women of Tehran x3 $18.99". */
export function linesFromTextList(text) {
  const out = [];
  const rawLines = String(text).split(/\r?\n/);
  let structured = 0, nonEmpty = 0;
  rawLines.forEach((line, i) => {
    let s = line.trim();
    if (!s || /^#/.test(s)) return;
    nonEmpty++;
    const raw = {};
    const isbnMatch = s.match(/(?:isbn:?\s*)?((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx])\b/i);
    if (isbnMatch) { raw.isbn = isbnMatch[1]; s = s.replace(isbnMatch[0], " "); }
    for (const re of QTY_PATTERNS) {
      const m = s.match(re);
      if (m) { raw.qtyReceived = Number(m[1]); s = s.replace(m[0], " "); break; }
    }
    const price = s.match(/(sell(?:ing)?(?: for| price)?:?|price:?|@)?\s*\$\s?(\d+(?:\.\d{2})?)/i);
    if (price) {
      // Only an explicit "sell"/"price:" label counts as Mandy's price; a bare "$x" is just noted.
      if (price[1]) raw.sellingPrice = price[2]; else raw.suggestedRetail = price[2];
      s = s.replace(price[0], " ");
    }
    const fmt = s.match(/\b(paperback|hardcover|hardback|board book|mass market|pb|hc)\b/i);
    if (fmt) { raw.format = fmt[1]; s = s.replace(fmt[0], " "); }
    s = s.replace(/^[\s\-–•*\d.)]+(?=[A-Za-z])/, "").replace(/\s+/g, " ").replace(/[\s,;|–-]+$/, "").trim();
    const by = s.match(/^(.*?)\s+(?:by|-|–|\|)\s+(.+)$/i);
    if (by) { raw.title = by[1]; raw.author = by[2]; } else raw.title = s;
    if (raw.isbn || raw.title) {
      if (raw.isbn || by) structured++;
      out.push(finalizeLine(raw, { label: `line ${i + 1}` }));
    }
  });
  return { lines: out, structured: nonEmpty > 0 && structured / nonEmpty >= 0.6 };
}

/** True when a text blob is probably a book list we can parse without AI. */
export function looksLikeSimpleList(text) {
  const ls = String(text).split(/\r?\n/).filter((l) => l.trim());
  if (!ls.length || ls.length > 400) return false;
  const withIsbn = ls.filter((l) => [...l.matchAll(/(?:\d[\s-]?){9,12}[\dXx]/g)].some((m) => normalizeIsbn(m[0]).status === "valid")).length;
  return withIsbn / ls.length >= 0.6;
}
