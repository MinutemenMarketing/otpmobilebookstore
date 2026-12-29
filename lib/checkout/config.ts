/**
 * Server-only checkout settings, set in Vercel. None of them may be given a NEXT_PUBLIC_ prefix.
 *
 *   CLOVER_ENVIRONMENT    "sandbox" on Preview, "production" on Production
 *   CLOVER_MERCHANT_ID    13-character merchant id
 *   CLOVER_PUBLIC_TOKEN   Ecommerce API public token. The browser needs it to load Clover's card fields.
 *   CLOVER_PRIVATE_TOKEN  Ecommerce API private token. Never leaves the server.
 *   CLOVER_LIVE_PAYMENTS  "on" to take real cards. Production only; leave it unset until launch.
 *   DATABASE_URL          Postgres connection string (POSTGRES_URL also works)
 */
import { SHIPPING_RATES, TEST_SHIPPING_RATE, type ShippingRate } from "./shipping";
import { SALES_TAX, TEST_SALES_TAX, type SalesTaxRule } from "./tax";

export type PaymentMode = "test" | "live";

export interface CheckoutConfig {
  mode: PaymentMode;
  merchantId: string;
  publicToken: string;
  privateToken: string;
  apiBase: string;
  sdkUrl: string;
  shippingRates: ShippingRate[];
  salesTax: SalesTaxRule[];
}

// https://docs.clover.com/dev/docs/ecommerce-api-tutorials
const HOSTS: Record<PaymentMode, { apiBase: string; sdkUrl: string }> = {
  test: { apiBase: "https://scl-sandbox.dev.clover.com", sdkUrl: "https://checkout.sandbox.dev.clover.com/sdk.js" },
  live: { apiBase: "https://scl.clover.com", sdkUrl: "https://checkout.clover.com/sdk.js" },
};

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

export function paymentMode(): PaymentMode | null {
  if (process.env.CLOVER_ENVIRONMENT === "sandbox") return "test";
  if (process.env.CLOVER_ENVIRONMENT === "production") return "live";
  return null;
}

/** What still has to be set before checkout can open. Setting names only, never values. */
export function missingCheckoutSettings(): string[] {
  const missing: string[] = [];
  const mode = paymentMode();
  const isProduction = process.env.VERCEL_ENV === "production";
  if (!mode) missing.push("CLOVER_ENVIRONMENT");
  // Sandbox in production would "sell" real books for no money; live tokens on a preview would
  // charge real cards while testing. Refuse both.
  else if (isProduction && mode === "test") missing.push('CLOVER_ENVIRONMENT ("production" needed)');
  else if (!isProduction && mode === "live") missing.push('CLOVER_ENVIRONMENT ("sandbox" needed)');
  for (const name of ["CLOVER_MERCHANT_ID", "CLOVER_PUBLIC_TOKEN", "CLOVER_PRIVATE_TOKEN"]) {
    if (!process.env[name]) missing.push(name);
  }
  // The public token is sent to every shopper, so the private one must never end up in its place.
  if (process.env.CLOVER_PUBLIC_TOKEN && process.env.CLOVER_PUBLIC_TOKEN === process.env.CLOVER_PRIVATE_TOKEN) {
    missing.push("CLOVER_PUBLIC_TOKEN (it holds the private token)");
  }
  if (!databaseUrl()) missing.push("DATABASE_URL");
  if (mode === "live") {
    if (process.env.CLOVER_LIVE_PAYMENTS !== "on") missing.push("CLOVER_LIVE_PAYMENTS");
    if (SHIPPING_RATES.length === 0) missing.push("shipping price (lib/checkout/shipping.ts)");
    if (SALES_TAX === null) missing.push("sales tax (lib/checkout/tax.ts)");
  }
  return missing;
}

/** Null until every required setting is present, so checkout stays closed rather than half-working. */
export function getCheckoutConfig(): CheckoutConfig | null {
  const mode = paymentMode();
  if (!mode || missingCheckoutSettings().length > 0) return null;
  // These two point local tests at a stand-in for Clover. They are ignored on Vercel.
  const local = (name: string) => (process.env.VERCEL ? undefined : process.env[name]);
  return {
    mode,
    merchantId: process.env.CLOVER_MERCHANT_ID!,
    publicToken: process.env.CLOVER_PUBLIC_TOKEN!,
    privateToken: process.env.CLOVER_PRIVATE_TOKEN!,
    apiBase: local("CLOVER_API_BASE") || HOSTS[mode].apiBase,
    sdkUrl: local("CLOVER_SDK_URL") || HOSTS[mode].sdkUrl,
    shippingRates: SHIPPING_RATES.length > 0 ? SHIPPING_RATES : [TEST_SHIPPING_RATE],
    salesTax: SALES_TAX ?? TEST_SALES_TAX,
  };
}
