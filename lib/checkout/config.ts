/**
 * Server-only checkout settings. Every value comes from environment variables set in Vercel;
 * none of them may ever be given a NEXT_PUBLIC_ prefix.
 *
 *   STRIPE_SECRET_KEY         sk_test_… on Preview, sk_live_… on Production
 *   STRIPE_WEBHOOK_SECRET     whsec_… for the /api/stripe/webhook endpoint
 *   STRIPE_SHIPPING_RATE_IDS  shr_… ids from the Stripe dashboard, comma separated (max 5)
 *   DATABASE_URL              Postgres connection string (POSTGRES_URL also works)
 *   SHIPPING_COUNTRIES        optional, two-letter codes, defaults to US
 */
export type PaymentMode = "test" | "live";

export interface CheckoutConfig {
  mode: PaymentMode;
  secretKey: string;
  webhookSecret: string;
  shippingRateIds: string[];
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
  if (!process.env.STRIPE_WEBHOOK_SECRET) missing.push("STRIPE_WEBHOOK_SECRET");
  if (!databaseUrl()) missing.push("DATABASE_URL");
  if (list(process.env.STRIPE_SHIPPING_RATE_IDS).length === 0) missing.push("STRIPE_SHIPPING_RATE_IDS");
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
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
    shippingRateIds: list(process.env.STRIPE_SHIPPING_RATE_IDS).slice(0, 5),
    shippingCountries: countries.length > 0 ? countries : ["US"],
  };
}
