import { createHash } from "node:crypto";
import Stripe from "stripe";
import type { CheckoutConfig } from "./config";
import { query, transaction } from "./db";

const EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed",
  "checkout.session.expired",
];

/** Ties a saved signing secret to the Stripe key that created it, without storing the key. */
const keyId = (secretKey: string) => createHash("sha256").update(secretKey).digest("hex").slice(0, 32);

/** The address Stripe should call. Uses the branch's own address on previews, so it never changes. */
function webhookUrl(): string | null {
  const host =
    process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_BRANCH_URL;
  return host ? `https://${host}/api/stripe/webhook` : null;
}

/**
 * Registers this site with Stripe the first time it takes an order, so nobody has to copy a signing
 * secret by hand. Setting STRIPE_WEBHOOK_SECRET turns this off.
 */
export async function ensureWebhook(stripe: Stripe, config: CheckoutConfig): Promise<void> {
  if (config.webhookSecret) return;
  const url = webhookUrl();
  if (!url) {
    if (config.mode === "live") throw new Error("No public address for the Stripe webhook. Set STRIPE_WEBHOOK_SECRET.");
    return; // running locally: the success page confirms payment instead
  }
  const key = keyId(config.secretKey);
  const find = "SELECT 1 FROM stripe_webhooks WHERE key_id = $1 AND url = $2";
  if ((await query(find, [key, url])).length > 0) return;

  await transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(734120612)"); // two first orders, one webhook
    if ((await client.query(find, [key, url])).rowCount) return;
    const endpoint = await stripe.webhookEndpoints.create({
      url,
      enabled_events: EVENTS,
      api_version: Stripe.API_VERSION as Stripe.WebhookEndpointCreateParams.ApiVersion,
      description: "Off the Page online store (created by the site)",
    });
    if (!endpoint.secret) throw new Error("Stripe returned no webhook signing secret");
    await client.query("INSERT INTO stripe_webhooks (key_id, url, secret) VALUES ($1, $2, $3)", [key, url, endpoint.secret]);
  });
}

async function signingSecrets(config: CheckoutConfig): Promise<string[]> {
  if (config.webhookSecret) return [config.webhookSecret];
  const rows = await query<{ secret: string }>("SELECT secret FROM stripe_webhooks WHERE key_id = $1", [keyId(config.secretKey)]);
  return rows.map((r) => r.secret);
}

/** Returns the event only if Stripe signed it. */
export async function verifyEvent(stripe: Stripe, config: CheckoutConfig, body: string, signature: string): Promise<Stripe.Event> {
  for (const secret of await signingSecrets(config)) {
    try {
      return await stripe.webhooks.constructEventAsync(body, signature, secret);
    } catch (err) {
      if (!(err instanceof Stripe.errors.StripeSignatureVerificationError)) throw err;
    }
  }
  throw new Stripe.errors.StripeSignatureVerificationError(signature, body, { message: "No signing secret matches this webhook" });
}
