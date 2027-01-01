import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getCheckoutConfig, testerCode, type CheckoutConfig } from "./config";

/**
 * A private test of live checkout: CLOVER_LIVE_PAYMENTS is "testers", and only browsers that entered the
 * code at /checkout/test can pay. Everyone else sees that checkout isn't open.
 */
const COOKIE = "otp-tester";

/** What a tester's browser keeps. It proves they knew the code without storing it, and dies with the code. */
export const testerPass = (code: string) => createHmac("sha256", code).update("otp checkout tester").digest("hex");

export function passMatches(code: string | null, pass: string | undefined): boolean {
  if (!code || !pass) return false;
  const [expected, given] = [Buffer.from(testerPass(code)), Buffer.from(pass)];
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Lets this browser into the private test for a day. False if the code is wrong or no test is running. */
export async function admitTester(typed: unknown): Promise<boolean> {
  const code = testerCode();
  if (!code || typeof typed !== "string" || !passMatches(code, testerPass(typed.trim()))) return false;
  (await cookies()).set(COOKIE, testerPass(code), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 24 * 60 * 60,
  });
  return true;
}

/** Checkout's settings if this visitor may pay right now, otherwise null. */
export async function openCheckout(): Promise<CheckoutConfig | null> {
  const config = getCheckoutConfig();
  if (!config?.testersOnly) return config;
  return passMatches(testerCode(), (await cookies()).get(COOKIE)?.value) ? config : null;
}
