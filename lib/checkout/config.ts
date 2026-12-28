/**
 * Server-only checkout settings. Every value comes from environment variables set in Vercel;
 * none of them may ever be given a NEXT_PUBLIC_ prefix.
 *
 *   STRIPE_SECRET_KEY      sk_test_… on Preview, sk_live_… on Production
 *   DATABASE_URL           Postgres connection string (POSTGRES_URL also works)
 *   STRIPE_WEBHOOK_SECRET  optional, the site registers its own webhook when this is empty
 *   SHIPPING_COUNTRIES     optional, two-letter codes, defaults to US
 */
import { SHIPPING_RATES, TEST_SHIPPING_RATE, type ShippingRate } from "./shipping";

export type PaymentMode = "test" | "live";

export interface CheckoutConfig {
  mode: PaymentMode;
  secretKey: string;
  webhookSecret: string | null;
  shippingRates: ShippingRate[];
  shippingCountries: string[];
}

const list = (value: string | undefined) =>
  (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

export function paymentMode(): PaymentMode | null {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (/^(sk|rk)_test_/.test(key)) return "test";
  if (/^(sk|rk)_live_/.test(key)) return "live";
  return null;
}

/** What still has to be set before checkout can open. Setting names only, never values. */
export function missingCheckoutSettings(): string[] {
  const missing: string[] = [];
  const mode = paymentMode();
  const isProduction = process.env.VERCEL_ENV === "production";
  if (!mode) missing.push("STRIPE_SECRET_KEY");
  // A test key in production would "sell" real books for no money; a live key on a preview
  // would charge real cards while testing. Refuse both.
  else if (isProduction && mode === "test") missing.push("STRIPE_SECRET_KEY (live key needed)");
  else if (!isProduction && mode === "live") missing.push("STRIPE_SECRET_KEY (test key needed)");
  if (!databaseUrl()) missing.push("DATABASE_URL");
  if (mode === "live" && SHIPPING_RATES.length === 0) missing.push("shipping price (lib/checkout/shipping.ts)");
  return missing;
}

/** Null until every required setting is present, so checkout stays closed rather than half-working. */
export function getCheckoutConfig(): CheckoutConfig | null {
  const mode = paymentMode();
  if (!mode || missingCheckoutSettings().length > 0) return null;
  const countries = list(process.env.SHIPPING_COUNTRIES).map((c) => c.toUpperCase());
  return {
    mode,
    secretKey: process.env.STRIPE_SECRET_KEY!,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || null,
    shippingRates: SHIPPING_RATES.length > 0 ? SHIPPING_RATES : [TEST_SHIPPING_RATE],
    shippingCountries: countries.length > 0 ? countries : ["US"],
  };
}
