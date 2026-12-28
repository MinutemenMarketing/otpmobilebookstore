import { getAllBooks, getTee } from "../catalog";
import type { Cents } from "../types";

/** What the browser may send. Prices are only compared, never trusted. */
export interface RequestedLine {
  lineId: string;
  quantity: number;
  unitPriceCents: Cents;
}

export interface PricedLine {
  lineId: string;
  sku: string;
  title: string;
  variant: string | null;
  unitPriceCents: Cents;
  quantity: number;
  /** Units ever received, from the catalog. Seeds the live count in the database. */
  received: number;
  taxCode: string;
}

export interface LineIssue {
  lineId: string;
  kind: "unavailable" | "insufficient" | "price_changed";
  /** Units the shopper can still buy (0 for sold out). */
  available?: number;
  unitPriceCents?: Cents;
}

// Stripe product tax codes: https://docs.stripe.com/tax/tax-codes
const TAX_BOOK = "txcd_35010000";
const TAX_CLOTHING = "txcd_30011000";
const TAX_GENERAL = "txcd_99999999";

export const MAX_LINES = 50;

export function parseRequestedLines(input: unknown): RequestedLine[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_LINES) return null;
  const seen = new Set<string>();
  const lines: RequestedLine[] = [];
  for (const raw of input) {
    const { lineId, quantity, unitPriceCents } = (raw ?? {}) as Record<string, unknown>;
    if (typeof lineId !== "string" || lineId.length > 200 || seen.has(lineId)) return null;
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 99) return null;
    if (!Number.isInteger(unitPriceCents)) return null;
    seen.add(lineId);
    lines.push({ lineId, quantity: quantity as number, unitPriceCents: unitPriceCents as number });
  }
  return lines;
}

/**
 * Looks one cart line up in the catalog. Returns null for anything that must not be sold online:
 * unknown ids, unpublished books, unconfirmed (demo) prices and items with no confirmed count.
 */
function resolveLine(lineId: string): Omit<PricedLine, "quantity"> | null {
  const [kind, slug, optionId, ...rest] = lineId.split(":");
  if (rest.length > 0) return null;

  if (kind === "book") {
    const book = getAllBooks().find((b) => b.slug === slug);
    const format = book?.formats.find((f) => f.id === optionId);
    if (!book || !format || !book.isbn || book.demoPricing || book.stockCount === undefined) return null;
    return {
      lineId,
      sku: book.isbn,
      title: book.title,
      variant: format.label,
      unitPriceCents: format.priceCents,
      received: book.stockCount,
      taxCode: book.genres.includes("Stationery") ? TAX_GENERAL : TAX_BOOK,
    };
  }

  if (kind === "apparel") {
    const tee = getTee();
    const variant = tee.slug === slug ? tee.variants.find((v) => v.id === optionId) : undefined;
    if (!variant || tee.demoPricing || variant.stockCount === undefined) return null;
    return {
      lineId,
      sku: `${tee.slug}-${variant.id}`,
      title: tee.name,
      variant: `Size ${variant.size}`,
      unitPriceCents: tee.priceCents,
      received: variant.stockCount,
      taxCode: TAX_CLOTHING,
    };
  }

  return null;
}

export function priceLines(requested: RequestedLine[]): { lines: PricedLine[]; issues: LineIssue[] } {
  const lines: PricedLine[] = [];
  const issues: LineIssue[] = [];
  for (const { lineId, quantity, unitPriceCents } of requested) {
    const line = resolveLine(lineId);
    if (!line) {
      issues.push({ lineId, kind: "unavailable", available: 0 });
      continue;
    }
    if (line.unitPriceCents !== unitPriceCents) {
      issues.push({ lineId, kind: "price_changed", unitPriceCents: line.unitPriceCents });
    }
    lines.push({ ...line, quantity });
  }
  return { lines, issues };
}
