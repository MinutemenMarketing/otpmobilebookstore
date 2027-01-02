/**
 * Server-only. Saves newsletter signups to the store's Brevo contact list. Mandy writes and sends the
 * newsletters in Brevo, which also handles unsubscribes.
 *
 *   BREVO_API_KEY   Brevo → Settings → SMTP & API → API keys. It opens the whole account, so it's a secret.
 *   BREVO_LIST_ID   The number beside the list's name in Brevo → Contacts → Lists
 */

export type SubscribeResult =
  /** Brevo was read back and has this address on the list, able to get campaigns. */
  | "saved"
  /** On Brevo's do-not-email list: they unsubscribed, or an email to them bounced. */
  | "blocked"
  | "invalid-email"
  | "not-configured"
  | "failed";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIMEOUT_MS = 8_000;
/** Waits before each look at the saved contact, in case Brevo takes a moment to show it. */
const READ_BACK_DELAYS_MS = [0, 400, 1_200];

interface BrevoContact {
  listIds?: number[];
  listUnsubscribed?: number[] | null;
  emailBlacklisted?: boolean;
}

export async function addSubscriber(input: unknown): Promise<SubscribeResult> {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL_RE.test(email)) return "invalid-email";

  const apiKey = process.env.BREVO_API_KEY;
  const listId = Number(process.env.BREVO_LIST_ID);
  if (!apiKey || !Number.isSafeInteger(listId) || listId <= 0) return "not-configured";

  // Points local tests at a stand-in for Brevo. Ignored on Vercel.
  const base = (!process.env.VERCEL && process.env.BREVO_API_BASE) || "https://api.brevo.com";
  const call = (path: string, init?: RequestInit) =>
    fetch(`${base}/v3${path}`, {
      ...init,
      headers: { "api-key": apiKey, accept: "application/json", "content-type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  try {
    // updateEnabled makes signing up twice harmless. emailBlacklisted is left out on purpose: anyone can
    // type any address here, so this form must not undo somebody's unsubscribe.
    const saved = await call("/contacts", {
      method: "POST",
      body: JSON.stringify({ email, listIds: [listId], updateEnabled: true }),
    });
    if (!saved.ok) {
      const code = await errorCode(saved);
      console.error(`[newsletter] Brevo didn't save a signup (${saved.status} ${code})`);
      return "failed";
    }

    for (const delay of READ_BACK_DELAYS_MS) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      const res = await call(`/contacts/${encodeURIComponent(email)}?identifierType=email_id`);
      if (res.status === 404) continue;
      if (!res.ok) {
        console.error(`[newsletter] couldn't read a signup back from Brevo (${res.status} ${await errorCode(res)})`);
        return "failed";
      }
      const contact = (await res.json()) as BrevoContact;
      if (contact.emailBlacklisted || contact.listUnsubscribed?.includes(listId)) return "blocked";
      if (contact.listIds?.includes(listId)) return "saved";
    }
    console.error("[newsletter] Brevo accepted a signup but it isn't on the list");
    return "failed";
  } catch (err) {
    console.error(`[newsletter] couldn't reach Brevo (${err instanceof Error ? err.name : "unknown error"})`);
    return "failed";
  }
}

/** Brevo's short error code. Its message can repeat the visitor's address, so that stays out of the logs. */
async function errorCode(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
  return typeof body?.code === "string" ? body.code.slice(0, 40) : "no code";
}
