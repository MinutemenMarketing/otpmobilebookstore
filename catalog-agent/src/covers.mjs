// Finds and validates a cover image for an ISBN. A cover is only accepted if it:
//  - actually decodes as an image (not an HTML error page or a 1x1 "no cover" placeholder),
//  - is big enough not to look blurry on the 700px product page (smaller ones are flagged, tiny ones rejected),
//  - is book-shaped, and
//  - (when the AI is configured) shows the right title/author with no stickers or labels.
// Covers are never stretched beyond the site's existing pipeline, and an existing cover on the
// site is never replaced by this code.
import sharp from "sharp";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";

export const MIN_WIDTH = 250;    // below this: rejected (visibly blurry at display size)
export const GOOD_WIDTH = 500;   // below this: accepted but flagged "low resolution"

let fetchImpl = (...a) => fetch(...a);
export function setCoverFetch(fn) { fetchImpl = fn; }

async function download(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetchImpl(url, { headers: { "User-Agent": "otp-catalog-agent/1.0" }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
      if (res.status === 404) return null;
      if (!res.ok) { if (i === 3) return null; await new Promise((r) => setTimeout(r, 700 * i)); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length > 0 ? buf : null;
    } catch {
      if (i === 3) return null;
      await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
  return null;
}

export async function inspectImage(buf) {
  if (!buf || buf.length < 1500) return { ok: false, reason: "placeholder or empty image" };
  let meta;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    return { ok: false, reason: "not an image" };
  }
  const { width = 0, height = 0, format } = meta;
  if (!["jpeg", "png", "webp", "gif"].includes(format)) return { ok: false, reason: `unsupported image format ${format}` };
  if (width < MIN_WIDTH) return { ok: false, reason: `too small (${width}px wide)`, width, height };
  const ratio = height / width;
  if (ratio < 0.6 || ratio > 1.9) return { ok: false, reason: "not book-shaped", width, height };
  // A nearly single-colour image is a generic placeholder ("image not available").
  const stats = await sharp(buf).stats();
  const spread = stats.channels.slice(0, 3).reduce((s, c) => s + c.stdev, 0) / 3;
  if (spread < 6) return { ok: false, reason: "blank placeholder image", width, height };
  return { ok: true, width, height, format, lowRes: width < GOOD_WIDTH };
}

/**
 * Returns { status: "ok"|"low-res"|"missing", url?, source?, width?, height?, cachedPath?, notes[] }
 */
export async function findCover({ isbn, title, author, candidates, cacheDir, ai }) {
  const notes = [];
  const passing = [];
  for (const c of candidates.slice(0, 5)) {
    const buf = await download(c.url);
    if (!buf) continue;
    const info = await inspectImage(buf);
    if (!info.ok) { notes.push(`${c.name}: ${info.reason}`); continue; }
    passing.push({ ...c, buf, info });
  }
  passing.sort((a, b) => b.info.width - a.info.width);
  for (const p of passing) {
    let aiNote = null;
    if (ai) {
      try {
        const jpeg = await sharp(p.buf).resize({ width: 600, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
        const verdict = await ai.checkCover({ image: jpeg, mediaType: "image/jpeg", title, author });
        if (!verdict.showsBookCover || verdict.titleMatches === "no" || verdict.authorMatches === "no") { notes.push(`${p.name}: doesn't look like this book`); continue; }
        if (verdict.obstructed) { notes.push(`${p.name}: sticker/label over the cover`); continue; }
        if (verdict.titleMatches === "unclear") aiNote = "Cover text was hard to read — give it a quick look.";
      } catch {
        aiNote = "Cover wasn't double-checked automatically — give it a quick look.";
      }
    } else {
      aiNote = "Cover wasn't double-checked automatically — give it a quick look.";
    }
    let cachedPath = null;
    if (cacheDir) {
      await mkdir(cacheDir, { recursive: true });
      cachedPath = path.join(cacheDir, `${isbn}.jpg`);
      await writeFile(cachedPath, await sharp(p.buf).jpeg({ quality: 92 }).toBuffer());
    }
    return {
      status: p.info.lowRes ? "low-res" : "ok",
      url: p.url,
      source: p.name,
      width: p.info.width,
      height: p.info.height,
      cachedPath,
      notes: [...(p.info.lowRes ? [`Only a small cover was found (${p.info.width}px) — it may look soft.`] : []), ...(aiNote ? [aiNote] : [])],
    };
  }
  return { status: "missing", notes: notes.length ? notes : ["No cover image found."] };
}

/** Bytes of the chosen cover for applying to the site (re-downloads if the cache was cleared). */
export async function coverBytes(cover) {
  if (cover.cachedPath) {
    try { return await readFile(cover.cachedPath); } catch { /* fall through */ }
  }
  const buf = cover.url ? await download(cover.url) : null;
  if (!buf || !(await inspectImage(buf)).ok) return null;
  return sharp(buf).jpeg({ quality: 92 }).toBuffer();
}
