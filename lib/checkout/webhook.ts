import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Clover's payment notices. https://docs.clover.com/dev/docs/ecomm-hosted-checkout-webhook
 */
export interface PaymentNotice {
  approved: boolean;
  paymentId: string;
  merchantId: string;
  sessionId: string;
  /** Null if we can't tell the amount from Clover's message. */
  amountCents: number | null;
}

/** Whether the notice was signed with our Signing Secret, using the body exactly as it arrived. */
export function isFromClover(body: string, header: string | null, secret: string): boolean {
  const parts = (header ?? "").split(",").map((part) => part.trim());
  const time = parts.find((part) => part.startsWith("t="))?.slice(2);
  if (!time || !secret) return false;
  const expected = createHmac("sha256", secret).update(`${time}.${body}`).digest();
  return parts.some((part) => {
    if (!part.startsWith("v1=")) return false;
    const given = Buffer.from(part.slice(3), "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/**
 * Reads a notice, or returns null for anything that isn't a payment result. Clover lists the fields
 * ("Created Time", "MerchantId") without showing the JSON, so capitals and spaces in names don't matter.
 */
export function readNotice(body: string): PaymentNotice | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const fields = new Map(Object.entries(data).map(([key, value]) => [key.toLowerCase().replace(/[^a-z]/g, ""), value]));
  const text = (key: string) => {
    const value = fields.get(key);
    return typeof value === "string" ? value.trim() : "";
  };

  const status = text("status").toUpperCase();
  if (text("type").toUpperCase() !== "PAYMENT" || (status !== "APPROVED" && status !== "DECLINED") || !text("data")) return null;
  // "Approved for 100" means 100 cents. Anything else isn't a number we should guess at.
  const amount = text("message").match(/\bfor\s+(\d{1,9})\s*$/i);
  return {
    approved: status === "APPROVED",
    paymentId: text("id"),
    merchantId: text("merchantid"),
    sessionId: text("data"),
    amountCents: amount ? Number(amount[1]) : null,
  };
}

/** Field names and types only, so an unexpected notice can be logged without anyone's details. */
export function shapeOf(body: string): string {
  try {
    const data = JSON.parse(body) as object;
    return Object.entries(data).map(([key, value]) => `${key}: ${typeof value}`).join(", ") || "empty";
  } catch {
    return "not JSON";
  }
}
