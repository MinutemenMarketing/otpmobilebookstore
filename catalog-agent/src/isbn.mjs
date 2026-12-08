// ISBN handling. ISBNs are always kept as strings (never numbers) so leading zeros survive.

/** Strips spaces/hyphens and uppercases a trailing x. Returns "" for non-ISBN-shaped input. */
export function cleanIsbn(raw) {
  if (raw === null || raw === undefined) return "";
  const s = String(raw).replace(/^\s*(isbn(-1[03])?:?)\s*/i, "").replace(/[\s‐-―-]/g, "").toUpperCase();
  return /^(\d{9}[\dX]|\d{13})$/.test(s) ? s : "";
}

export function isValidIsbn10(s) {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (s[i] === "X" ? 10 : Number(s[i])) * (10 - i);
  return sum % 11 === 0;
}

export function isValidIsbn13(s) {
  if (!/^\d{13}$/.test(s)) return false;
  if (!s.startsWith("978") && !s.startsWith("979")) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
  return sum % 10 === 0;
}

export function isbn10to13(s) {
  const core = "978" + s.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  return core + ((10 - (sum % 10)) % 10);
}

/**
 * Normalizes anything ISBN-like to a validated ISBN-13.
 * Returns { isbn13, status } where status is "valid" | "invalid-checksum" | "missing".
 * A supplier SKU or random 13-digit code is "invalid-checksum" (or "missing") — never trusted.
 */
export function normalizeIsbn(raw) {
  const s = cleanIsbn(raw);
  if (!s) return { isbn13: null, status: raw && String(raw).trim() ? "invalid" : "missing", raw: raw ? String(raw) : null };
  if (s.length === 10) return isValidIsbn10(s) ? { isbn13: isbn10to13(s), status: "valid" } : { isbn13: null, status: "invalid", raw: s };
  return isValidIsbn13(s) ? { isbn13: s, status: "valid" } : { isbn13: null, status: "invalid", raw: s };
}

/** Finds every checksum-valid ISBN in free text (used to cross-check AI extraction). */
export function findIsbnsInText(text) {
  const out = new Set();
  const re = /(?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx]/g;
  for (const m of String(text || "").matchAll(re)) {
    const n = normalizeIsbn(m[0]);
    if (n.status === "valid") out.add(n.isbn13);
  }
  return out;
}
