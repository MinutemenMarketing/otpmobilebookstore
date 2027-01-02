import type { CheckoutConfig } from "./config";
import type { Contact } from "./contact";
import { needsAddress, taxStateFor, type FulfillmentMethod } from "./fulfillment";
import type { PricedLine } from "./pricing";
import { cloverRate } from "./tax";

/**
 * Clover's Hosted Checkout. We send the cart, Clover answers with the address of a payment page, and the
 * shopper pays there. Cards never touch this site.
 * https://docs.clover.com/dev/docs/creating-a-hosted-checkout-session
 *
 * Clover has no way to look a session up or cancel it. The signed notice it sends to
 * /api/clover/webhook is the only word on whether someone paid (see webhook.ts).
 */
export interface CloverSession {
  id: string;
  url: string;
  expiresAt: Date;
}

export interface SessionRequest {
  reference: string;
  lines: PricedLine[];
  method: FulfillmentMethod;
  contact: Contact;
  /** This site's address, for example https://shop.example. */
  origin: string;
}

/** Where Clover sends the shopper afterwards. The same addresses belong in Clover's dashboard, which wins. */
export const RETURN_PATHS = {
  success: "/checkout/success",
  failure: "/checkout/failed",
  cancel: "/checkout/canceled",
} as const;

const SESSION_MINUTES = 15;

function sessionBody(config: CheckoutConfig, { reference, lines, method, contact, origin }: SessionRequest) {
  const state = taxStateFor(method, contact.state);
  const rule = config.salesTax.find((r) => r.state === state);
  const taxRates = rule ? { taxRates: [{ id: rule.cloverId, name: rule.cloverName, rate: cloverRate(rule.percent) }] } : {};

  return {
    customer: {
      firstName: contact.firstName,
      lastName: contact.lastName,
      email: contact.email,
      ...(needsAddress(method) && {
        address: {
          address1: contact.address1, address2: contact.address2, city: contact.city, state: contact.state,
          zip: contact.zip, country: "US",
        },
      }),
    },
    redirectUrls: {
      success: origin + RETURN_PATHS.success,
      failure: origin + RETURN_PATHS.failure,
      cancel: origin + RETURN_PATHS.cancel,
    },
    tips: { enabled: false }, // a tip would change the amount we check the payment against
    shoppingCart: {
      lineItems: [
        ...lines.map((line, i) => ({
          name: `${line.title}${line.variant ? ` (${line.variant})` : ""}`.slice(0, 120),
          price: line.unitPriceCents,
          unitQty: line.quantity,
          // Ties the sale in Clover's dashboard to the order in our database.
          ...(i === 0 && { note: `Website order ${reference}. ${method.label}.` }),
          ...taxRates,
        })),
        ...(method.amountCents > 0
          ? [{ name: method.label, price: method.amountCents, unitQty: 1, ...(rule?.taxesShipping && taxRates) }]
          : []),
      ],
    },
  };
}

/** Only ever send a shopper to Clover, whatever the answer says. */
function isCloverPage(config: CheckoutConfig, address: string): boolean {
  const url = URL.parse(address);
  if (!url) return false;
  if (url.origin === new URL(config.apiBase).origin) return true;
  return url.protocol === "https:" && /(^|\.)clover\.com$/.test(url.hostname);
}

/** Clover's guide shows milliseconds, its reference a date. Reads either, and doubts anything odd. */
function expiryOf(value: unknown): Date {
  const time = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  const minutes = (time - Date.now()) / 60_000;
  return new Date(minutes > 1 && minutes < 24 * 60 ? time : Date.now() + SESSION_MINUTES * 60_000);
}

/** Throws unless Clover gives a usable payment page. Nobody can pay for a session we threw away. */
export async function createSession(config: CheckoutConfig, request: SessionRequest): Promise<CloverSession> {
  const response = await fetch(`${config.apiBase}/invoicingcheckoutservice/v1/checkouts`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${config.privateToken}`,
      "Content-Type": "application/json",
      "User-Agent": "otpmobilebookstore/1.0",
      "X-Clover-Merchant-Id": config.merchantId,
    },
    body: JSON.stringify(sessionBody(config, request)),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const error = (data?.error ?? data ?? {}) as { code?: string; message?: string };
    throw new Error(`Clover refused the checkout session: ${response.status} ${error.code ?? ""} ${error.message ?? ""}`);
  }
  const { href, checkoutSessionId, expirationTime } = data ?? {};
  if (typeof checkoutSessionId !== "string" || !checkoutSessionId || typeof href !== "string" || !isCloverPage(config, href)) {
    throw new Error("Clover's answer has no usable payment page");
  }
  return { id: checkoutSessionId, url: href, expiresAt: expiryOf(expirationTime) };
}
