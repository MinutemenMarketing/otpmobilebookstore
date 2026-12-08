// Google service-account auth with no extra dependencies. The service account only sees what
// Mandy shares with it (the upload folder and the review sheet) — no passwords, no access to
// anything else in her Drive.
import { createSign } from "node:crypto";

const SCOPES = ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/spreadsheets"];

export function serviceAccountAuth(keyJson, { fetchFn = fetch } = {}) {
  const key = typeof keyJson === "string" ? JSON.parse(keyJson) : keyJson;
  if (!key?.client_email || !key?.private_key) throw new Error("Google service account key is missing client_email/private_key");
  let token = null, expiresAt = 0;

  async function fetchToken() {
    const now = Math.floor(Date.now() / 1000);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: key.client_email, scope: SCOPES.join(" "), aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
    const sig = createSign("RSA-SHA256").update(unsigned).sign(key.private_key).toString("base64url");
    const res = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    });
    if (!res.ok) throw new Error(`Google sign-in failed (${res.status}). Check the service account key.`);
    const data = await res.json();
    token = data.access_token;
    expiresAt = Date.now() + (data.expires_in - 120) * 1000;
  }

  /** Authenticated fetch: refreshes expired tokens, retries 401 once and 429/5xx with backoff. */
  async function gfetch(url, init = {}, attempt = 1) {
    if (!token || Date.now() > expiresAt) await fetchToken();
    const res = await fetchFn(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
    if (res.status === 401 && attempt === 1) { token = null; return gfetch(url, init, 2); }
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return gfetch(url, init, attempt + 1);
    }
    return res;
  }

  return { gfetch, email: key.client_email };
}
