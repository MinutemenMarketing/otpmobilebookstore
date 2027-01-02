/**
 * Server-only checkout settings, set in Vercel. None of them may be given a NEXT_PUBLIC_ prefix.
 *
 *   CLOVER_ENVIRONMENT       "sandbox" on Preview, "production" on Production
 *   CLOVER_MERCHANT_ID       13-character merchant id
 *   CLOVER_PRIVATE_TOKEN     Private token of the "Hosted checkout" type. Starts payments.
 *   CLOVER_WEBHOOK_SECRET    Signing Secret from Clover's Hosted Checkout page. Proves notices are Clover's.
 *   CLOVER_LIVE_PAYMENTS     Production only. "testers" takes real cards from people with the test code, "on"
 *                            from everyone. Anything else keeps checkout closed.
 *   CHECKOUT_TEST_CODE       For "testers". The code to enter at /checkout/test, 16 characters or more.
 *   CLOVER_TEST_TAX_RATE_ID  Optional, sandbox only. Id of a 10% tax rate in the test merchant.
 *   OWNER_CODE               Opens /owner, where the store sees orders and enters weights. 20 characters or more.
 *   DATABASE_URL             Postgres connection string (POSTGRES_URL also works)
 */
import { FULFILLMENT, PACKAGES, TEST_FULFILLMENT, TEST_PACKAGES, type FulfillmentRule } from "./fulfillment";
import type { Package } from "./shipping";
import { SALES_TAX, testSalesTax, type SalesTaxRule } from "./tax";

export type PaymentMode = "test" | "live";

export interface CheckoutConfig {
  mode: PaymentMode;
  merchantId: string;
  privateToken: string;
  apiBase: string;
  fulfillment: FulfillmentRule[];
  packages: Package[];
  salesTax: SalesTaxRule[];
  /** Real payments, but only from browsers that entered the test code. Use `openCheckout` to respect it. */
  testersOnly: boolean;
}

export interface WebhookConfig {
  mode: PaymentMode;
  merchantId: string;
  secret: string;
}

// https://docs.clover.com/dev/docs/clover-environments
const API_BASE: Record<PaymentMode, string> = {
  test: "https://apisandbox.dev.clover.com",
  live: "https://api.clover.com",
};

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

export function paymentMode(): PaymentMode | null {
  if (process.env.CLOVER_ENVIRONMENT === "sandbox") return "test";
  if (process.env.CLOVER_ENVIRONMENT === "production") return "live";
  return null;
}

/** The code that opens live checkout for a private test. Null unless a private test is switched on. */
export function testerCode(): string | null {
  const code = process.env.CHECKOUT_TEST_CODE ?? "";
  const on = paymentMode() === "live" && process.env.CLOVER_LIVE_PAYMENTS === "testers";
  return on && code.length >= 16 ? code : null;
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
  for (const name of ["CLOVER_MERCHANT_ID", "CLOVER_PRIVATE_TOKEN", "CLOVER_WEBHOOK_SECRET"]) {
    if (!process.env[name]) missing.push(name);
  }
  // Easy to mix up while copying from Clover. Every payment notice would be rejected.
  if (process.env.CLOVER_WEBHOOK_SECRET && process.env.CLOVER_WEBHOOK_SECRET === process.env.CLOVER_PRIVATE_TOKEN) {
    missing.push("CLOVER_WEBHOOK_SECRET (it holds the private token)");
  }
  if (!databaseUrl()) missing.push("DATABASE_URL");
  if (mode === "live") {
    if (process.env.CLOVER_LIVE_PAYMENTS === "testers") {
      if (!testerCode()) missing.push("CHECKOUT_TEST_CODE (16 characters or more)");
    } else if (process.env.CLOVER_LIVE_PAYMENTS !== "on") missing.push("CLOVER_LIVE_PAYMENTS");
    if (FULFILLMENT.length === 0) missing.push("shipping, pickup or delivery rules (lib/checkout/fulfillment.ts)");
    if (FULFILLMENT.some((rule) => rule.kind === "shipping") && PACKAGES.length === 0) {
      missing.push("package sizes and weights (lib/checkout/fulfillment.ts)");
    }
    if (SALES_TAX === null) missing.push("sales tax (lib/checkout/tax.ts)");
  }
  return missing;
}

/**
 * Null until every required setting is present, so checkout stays closed rather than half-working. Pages
 * and routes use `openCheckout` instead, which also keeps the public out during a private test.
 */
export function getCheckoutConfig(): CheckoutConfig | null {
  const mode = paymentMode();
  if (!mode || missingCheckoutSettings().length > 0) return null;
  return {
    mode,
    merchantId: process.env.CLOVER_MERCHANT_ID!,
    privateToken: process.env.CLOVER_PRIVATE_TOKEN!,
    // Points local tests at a stand-in for Clover. Ignored on Vercel.
    apiBase: (!process.env.VERCEL && process.env.CLOVER_API_BASE) || API_BASE[mode],
    fulfillment: FULFILLMENT.length > 0 ? FULFILLMENT : mode === "test" ? TEST_FULFILLMENT : [],
    packages: PACKAGES.length > 0 ? PACKAGES : mode === "test" ? TEST_PACKAGES : [],
    salesTax: SALES_TAX ?? (mode === "test" ? testSalesTax() : []),
    testersOnly: mode === "live" && process.env.CLOVER_LIVE_PAYMENTS !== "on",
  };
}

/**
 * Needs less than checkout does: after checkout is switched off, Clover can still be reporting payments
 * that were already under way.
 */
export function getWebhookConfig(): WebhookConfig | null {
  const mode = paymentMode();
  const merchantId = process.env.CLOVER_MERCHANT_ID;
  const secret = process.env.CLOVER_WEBHOOK_SECRET;
  return mode && merchantId && secret && databaseUrl() ? { mode, merchantId, secret } : null;
}
