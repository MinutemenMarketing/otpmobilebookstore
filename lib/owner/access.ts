import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { databaseUrl } from "../checkout/config";
import { query } from "../checkout/db";

/**
 * The store's private pages at /owner. They show customers' names and addresses, so every page, action and
 * download checks `isOwner` for itself. Without OWNER_CODE and a database they don't exist.
 */
const COOKIE = "otp-owner";
const HOURS = 12;
const MAX_FAILURES = 10;

export function ownerCode(): string | null {
  const code = process.env.OWNER_CODE ?? "";
  return code.length >= 20 && databaseUrl() ? code : null;
}

const sign = (code: string, text: string) => createHmac("sha256", code).update(`otp owner ${text}`).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** What a signed-in browser keeps: an end time nobody can change without the code. It dies when the code changes. */
export const ownerPass = (code: string, until: number) => `${until}.${sign(code, String(until))}`;

export function ownerPassValid(code: string | null, pass: string | undefined, now = Date.now()): boolean {
  const [until = "", signature = "", ...rest] = (pass ?? "").split(".");
  return Boolean(code) && rest.length === 0 && /^\d+$/.test(until) && Number(until) > now && same(signature, sign(code!, until));
}

export async function isOwner(): Promise<boolean> {
  return ownerPassValid(ownerCode(), (await cookies()).get(COOKIE)?.value);
}

export type SignIn = "ok" | "wrong" | "wait";

/** Ten wrong codes from one address close the door to it for 15 minutes. */
export async function signInOwner(typed: unknown): Promise<SignIn> {
  const code = ownerCode();
  if (!code) return "wrong";
  // Vercel sets this header itself, so the first address is the visitor's and can't be faked.
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "127.0.0.1";
  const visitor = sign(code, `visitor ${ip}`);
  const [{ n }] = await query<{ n: number }>(
    "SELECT count(*)::int AS n FROM owner_failed_sign_ins WHERE visitor_key = $1 AND at > now() - interval '15 minutes'",
    [visitor],
  );
  if (n >= MAX_FAILURES) return "wait";
  if (typeof typed !== "string" || !same(sign(code, typed.trim()), sign(code, code))) {
    await query("DELETE FROM owner_failed_sign_ins WHERE at < now() - interval '1 day'");
    await query("INSERT INTO owner_failed_sign_ins (visitor_key) VALUES ($1)", [visitor]);
    return "wrong";
  }
  (await cookies()).set(COOKIE, ownerPass(code, Date.now() + HOURS * 3_600_000), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/owner", maxAge: HOURS * 3600,
  });
  return "ok";
}

export async function signOutOwner(): Promise<void> {
  (await cookies()).set(COOKIE, "", { path: "/owner", maxAge: 0 });
}
