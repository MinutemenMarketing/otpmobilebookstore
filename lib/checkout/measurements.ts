import type { ImportedMeasurements, Measurements } from "../types";
import type { CheckoutConfig } from "./config";
import { query } from "./db";
import { quoteMethods, type Quote } from "./fulfillment";
import type { PricedLine } from "./pricing";

/**
 * Weights and sizes come from two places. What the store measures is saved in the database and always wins.
 * What an import finds goes in `lib/catalog.ts` with its source, and counts only once `verified` is true.
 * Imports never write to the database, so they can't undo a correction.
 */
interface Row {
  sku: string;
  // Postgres sends decimals as text.
  weight_oz: string | null;
  length_in: string | null;
  width_in: string | null;
  height_in: string | null;
  media_mail: boolean | null;
}

const toNumber = (value: string | null) => (value === null ? undefined : Number(value));

/** Everything the store has measured itself, or just these products. */
export async function readMeasured(skus?: string[]): Promise<Map<string, Measurements>> {
  const rows = await query<Row>(
    `SELECT sku, weight_oz, length_in, width_in, height_in, media_mail FROM measurements WHERE $1::text[] IS NULL OR sku = ANY($1)`,
    [skus ?? null],
  );
  return new Map(rows.map((row) => [row.sku, {
    weightOz: toNumber(row.weight_oz), lengthIn: toNumber(row.length_in), widthIn: toNumber(row.width_in),
    heightIn: toNumber(row.height_in), mediaMail: row.media_mail ?? undefined,
  }]));
}

/** An empty field clears the store's own number, and a verified import counts again. */
export async function saveMeasured(sku: string, m: Measurements): Promise<void> {
  await query(
    `INSERT INTO measurements (sku, weight_oz, length_in, width_in, height_in, media_mail) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (sku) DO UPDATE SET weight_oz = EXCLUDED.weight_oz, length_in = EXCLUDED.length_in, width_in = EXCLUDED.width_in,
       height_in = EXCLUDED.height_in, media_mail = EXCLUDED.media_mail, updated_at = now()`,
    [sku, m.weightOz ?? null, m.lengthIn ?? null, m.widthIn ?? null, m.heightIn ?? null, m.mediaMail ?? null],
  );
}

/** The numbers to use for postage. */
export function combine(measured: Measurements | undefined, imported: ImportedMeasurements | undefined): Measurements {
  const fallback = imported?.verified ? imported : undefined;
  return {
    weightOz: measured?.weightOz ?? fallback?.weightOz,
    lengthIn: measured?.lengthIn ?? fallback?.lengthIn,
    widthIn: measured?.widthIn ?? fallback?.widthIn,
    heightIn: measured?.heightIn ?? fallback?.heightIn,
    mediaMail: measured?.mediaMail ?? fallback?.mediaMail,
  };
}

/** Every way to get this cart, priced on the server from the store's own numbers. */
export async function quoteCart(config: Pick<CheckoutConfig, "fulfillment" | "packages">, lines: PricedLine[]): Promise<Quote> {
  const measured = await readMeasured(lines.map((line) => line.sku));
  return quoteMethods(config.fulfillment, config.packages, lines.map(({ sku, title, quantity, imported }) => ({
    title, quantity, measurements: combine(measured.get(sku), imported),
  })));
}
