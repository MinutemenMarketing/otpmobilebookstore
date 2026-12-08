// Description drafts. The AI writes from verified source text only; deterministic checks then
// reject drafts that are too short/long, copy the source, use hype, or mention things the
// storefront shouldn't claim. With no real source text, we flag instead of inventing.
import { fingerprint, toPlainText } from "./text.mjs";

const BANNED = /\b(must[- ]read|unforgettable|page[- ]turner|masterpiece|tour de force|bestsell|best-sell|award|prize|acclaimed|critics|reviewers?|praised|new york times|oprah|endorse|you will love|you'll love|perfect for fans|ages? \d|grades? \d|book \d+ (of|in) the)\b/i;

function words(s) {
  return toPlainText(s).toLowerCase().replace(/[^a-z0-9'\s]/g, " ").split(/\s+/).filter(Boolean);
}

/** True if the draft shares any run of `n` consecutive words with the source. */
export function copiesSource(draft, sources, n = 7) {
  const d = words(draft);
  const grams = new Set();
  for (const s of sources) {
    const w = words(s);
    for (let i = 0; i + n <= w.length; i++) grams.add(w.slice(i, i + n).join(" "));
  }
  for (let i = 0; i + n <= d.length; i++) if (grams.has(d.slice(i, i + n).join(" "))) return true;
  return false;
}

export function checkDraft(text, sourceTexts) {
  const problems = [];
  const t = toPlainText(text);
  const wc = words(t).length;
  if (wc < 35) problems.push("too short");
  if (wc > 140) problems.push("too long");
  if (BANNED.test(t)) problems.push("uses claims or hype we don't allow");
  if (/[<>]|\*\*|#/.test(String(text))) problems.push("contains formatting");
  if (copiesSource(t, sourceTexts)) problems.push("copies the publisher's wording");
  return { text: t, problems };
}

/** The inputs a description depends on; unchanged inputs => no regeneration. */
export function descriptionInputs(facts) {
  return fingerprint({ t: facts.title, a: facts.author, s: facts.sources.map((s) => s.text) });
}

/**
 * Returns { status: "drafted"|"insufficient"|"failed"|"unavailable", text, sources[], inputFingerprint, notes[] }
 * `previous` is the item's current description state, reused when inputs haven't changed.
 */
export async function draftDescription({ ai, facts, previous }) {
  const inputFingerprint = descriptionInputs(facts);
  if (previous && previous.inputFingerprint === inputFingerprint && ["drafted", "insufficient"].includes(previous.status)) return previous;
  const sourcesMeta = facts.sources.map((s) => ({ name: s.name, url: s.url }));
  if (!facts.sources.length) {
    return { status: "insufficient", text: null, sources: [], inputFingerprint, notes: ["No publisher description was found, so we didn't write one. You can type a short description in the sheet."] };
  }
  // Not reused next run (only drafted/insufficient are), so it is written as soon as AI is set up.
  if (!ai) return { status: "unavailable", text: null, sources: sourcesMeta, inputFingerprint, notes: [] };
  const sourceTexts = facts.sources.map((s) => s.text);
  for (let attempt = 1; attempt <= 2; attempt++) {
    let res;
    try {
      res = await ai.draftDescription(facts);
    } catch {
      return { status: "failed", text: null, sources: sourcesMeta, inputFingerprint, notes: ["Couldn't write a description this time — it will be retried."], retry: true };
    }
    if (res.status === "insufficient" || !res.description) {
      return { status: "insufficient", text: null, sources: sourcesMeta, inputFingerprint, notes: ["The available book information doesn't say what it's about, so we didn't write one. You can type one in the sheet."] };
    }
    const { text, problems } = checkDraft(res.description, sourceTexts);
    if (!problems.length) return { status: "drafted", text, sources: sourcesMeta, inputFingerprint, generatedAt: new Date().toISOString(), notes: [] };
    if (attempt === 2) return { status: "failed", text: null, sources: sourcesMeta, inputFingerprint, notes: [`Draft didn't pass our checks (${problems.join(", ")}). Please write one in the sheet.`] };
  }
}

/** Existing site descriptions this short/generic are candidates for a better one. */
export function isThinSynopsis(s) {
  const t = String(s || "").trim();
  return t.length < 140 || /^(A|An) [^.]{0,60}\b(by|from)\b [^.]+\.$/i.test(t);
}
