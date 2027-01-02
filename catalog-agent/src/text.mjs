import { createHash } from "node:crypto";

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/** Short, stable id derived from parts (used for item ids and line keys). */
export function stableId(prefix, ...parts) {
  return `${prefix}_${sha256(parts.map((p) => String(p ?? "")).join("␟")).slice(0, 16)}`;
}

/** Deterministic JSON (sorted keys) so fingerprints don't change with key order. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function fingerprint(value) {
  return sha256(canonicalJson(value)).slice(0, 20);
}

const ARTICLES = /^(the|a|an)\s+/;

/** Title comparison key: lowercase, no subtitle/series parenthetical, no punctuation or leading article. */
export function titleKey(title) {
  return String(title || "")
    .toLowerCase()
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .split(/[:;]| - /)[0]
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(ARTICLES, "");
}

export function tokens(s) {
  return new Set(titleKey(s).split(" ").filter((t) => t.length > 1));
}

export function jaccard(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Last names from an author string like "Amal El-Mohtar, Max Gladstone" or "King, Stephen". */
export function authorSurnames(author) {
  const s = String(author || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  if (!s || s.includes("to be confirmed")) return new Set();
  // "King, Stephen" (one comma, single word before it) is Last, First; otherwise commas separate people.
  const commaParts = s.split(",");
  const lastFirst = commaParts.length === 2 && !/;|\band\b|&/.test(s) && commaParts[0].trim().split(/\s+/).length === 1;
  const people = lastFirst ? [commaParts.reverse().join(" ")] : s.split(/,|;|\band\b|&/);
  const out = new Set();
  for (const p of people) {
    const words = p.replace(/\(.*?\)|\btrans\.?.*$/g, "").replace(/[^a-z\s'-]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (words.length) out.add(words[words.length - 1]);
  }
  return out;
}

export function authorsOverlap(a, b) {
  const A = authorSurnames(a), B = authorSurnames(b);
  for (const x of A) if (B.has(x)) return true;
  return false;
}

export function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/** Plain-text cleanup for anything that may end up on the site (descriptions typed in the Sheet, etc). */
export function toPlainText(s, max = 1500) {
  return String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\s*\u2014\s*/g, ", ") // the site's rule: no em dashes in book text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** "$18.99", "18.99", "1,299.00" -> cents. Returns null for blank/invalid. */
export function parseMoneyToCents(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null;
  const m = String(v).replace(/[,\s]/g, "").match(/^\$?(\d+(?:\.\d{1,2})?)$/);
  if (!m) return null;
  const cents = Math.round(Number(m[1]) * 100);
  return cents > 0 ? cents : null;
}

export function centsToDollars(c) {
  return c === null || c === undefined ? "" : `$${(c / 100).toFixed(2)}`;
}

export function parseQuantity(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : null;
}
