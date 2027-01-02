// Book metadata by exact ISBN from Open Library and Google Books (both free; Google Books takes
// an optional API key for higher limits). Results are cached per ISBN so re-runs don't re-fetch.
// Fetched text (descriptions) is untrusted and only ever used as source material.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isbn10to13, cleanIsbn, isValidIsbn10 } from "../isbn.mjs";
import { jaccard, toPlainText } from "../text.mjs";

export const SITE_GENRES = ["Fiction", "Historical Fiction", "Children's", "Nonfiction", "Short Stories", "Romance", "Mystery & Thriller", "Stationery"];

const UA = { "User-Agent": "otp-catalog-agent/1.0 (+https://otpmobilebookstore.vercel.app)" };
const LANG = { eng: "English", spa: "Spanish", fre: "French", ger: "German", en: "English", es: "Spanish", fr: "French", de: "German" };
const CACHE_DAYS = 30;

export class TransientError extends Error {}

let fetchImpl = (...a) => fetch(...a);
export function setFetch(fn) { fetchImpl = fn; }

export const pacing = { scale: 1 }; // tests shorten the waits between retries
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * pacing.scale));

/** GET JSON with timeout, retries on 429/5xx/network (respecting Retry-After). 404 -> null. */
export async function getJson(url, { attempts = 4, headers = {} } = {}) {
  for (let i = 1; i <= attempts; i++) {
    let res;
    try {
      res = await fetchImpl(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(20_000) });
    } catch (err) {
      if (i === attempts) throw new TransientError(`network: ${err.message}`);
      await sleep(600 * 2 ** i);
      continue;
    }
    if (res.status === 404) return null;
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      if (i === attempts) throw new TransientError(`http ${res.status}`);
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : 800 * 2 ** i);
      continue;
    }
    return null; // other 4xx: treat as no data
  }
}

function langName(code) { return code ? LANG[code] || null : null; }

async function openLibrary(isbn) {
  const url = `https://openlibrary.org/isbn/${isbn}.json`;
  const ed = await getJson(url);
  if (!ed) return null;
  const authors = [];
  for (const a of ed.authors || []) {
    const au = await getJson(`https://openlibrary.org${a.key}.json`);
    if (au?.name) authors.push(au.name);
  }
  const work = ed.works?.[0]?.key ? await getJson(`https://openlibrary.org${ed.works[0].key}.json`) : null;
  if (!authors.length && work?.authors) {
    for (const a of work.authors.slice(0, 3)) {
      const au = a.author?.key ? await getJson(`https://openlibrary.org${a.author.key}.json`) : null;
      if (au?.name) authors.push(au.name);
    }
  }
  const desc = work?.description ? (typeof work.description === "string" ? work.description : work.description.value) : ed.description ? (typeof ed.description === "string" ? ed.description : ed.description.value) : null;
  return {
    name: "Open Library",
    url: `https://openlibrary.org${ed.key || `/isbn/${isbn}`}`,
    title: ed.title || null,
    subtitle: ed.subtitle || null,
    authors,
    publisher: ed.publishers?.[0] || null,
    publicationDate: ed.publish_date || null,
    pageCount: ed.number_of_pages || null,
    format: ed.physical_format || null,
    language: langName(ed.languages?.[0]?.key?.split("/").pop()),
    categories: (work?.subjects || []).slice(0, 25),
    description: desc ? toPlainText(desc.replace(/\(\[source\]\[\d+\]\)|\[\d+\]:\s*\S+/g, ""), 4000) : null,
    coverUrls: (ed.covers || []).filter((c) => c > 0).map((c) => `https://covers.openlibrary.org/b/id/${c}-L.jpg`),
  };
}

async function googleBooks(isbn, apiKey) {
  const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}${apiKey ? `&key=${apiKey}` : ""}`;
  const data = await getJson(url);
  // Edition check: only accept a volume whose identifiers include this exact ISBN.
  const item = (data?.items || []).find((it) => (it.volumeInfo?.industryIdentifiers || []).some((id) => {
    const c = cleanIsbn(id.identifier);
    return c === isbn || (c.length === 10 && isValidIsbn10(c) && isbn10to13(c) === isbn);
  }));
  if (!item) return null;
  const v = item.volumeInfo;
  const img = v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail;
  return {
    name: "Google Books",
    url: v.infoLink || `https://books.google.com/books?vid=${item.id}`,
    title: v.title || null,
    subtitle: v.subtitle || null,
    authors: v.authors || [],
    publisher: v.publisher || null,
    publicationDate: v.publishedDate || null,
    pageCount: v.pageCount || null,
    format: v.printType === "BOOK" ? null : v.printType || null,
    language: langName(v.language),
    categories: v.categories || [],
    description: v.description ? toPlainText(v.description, 4000) : null,
    // Google thumbnails are small; ask for a larger rendition, validated later like any cover.
    coverUrls: img ? [img.replace(/^http:/, "https:").replace(/&edge=curl/, "").replace(/zoom=\d/, "zoom=0")] : [],
  };
}

export function mapGenres(categories, title = "") {
  const s = [...categories, title].join(" | ").toLowerCase();
  const out = new Set();
  if (/juvenile|children|picture book|board book|preschool|kindergarten/.test(s)) out.add("Children's");
  if (/journal|diary|notebook|stationery|planner/.test(s)) out.add("Stationery");
  const fiction = /fiction|novel/.test(s) && !/nonfiction|non-fiction/.test(s);
  if (/historical fiction|fiction.{0,20}historical/.test(s)) { out.add("Fiction"); out.add("Historical Fiction"); }
  if (/romance|love stories/.test(s)) { out.add("Fiction"); out.add("Romance"); }
  if (/mystery|thriller|suspense|detective|crime fiction/.test(s)) { out.add("Fiction"); out.add("Mystery & Thriller"); }
  if (/short stories/.test(s)) { out.add("Fiction"); out.add("Short Stories"); }
  if (fiction) out.add("Fiction");
  if (!fiction && /biography|memoir|autobiography|history|science|nature|self-help|cooking|cookbook|true crime|social science|politic|religion|nonfiction|non-fiction|essays|music|sports|psychology|health|animals|travel|business|poetry/.test(s)) out.add("Nonfiction");
  if (out.has("Children's")) { out.delete("Nonfiction"); out.delete("Fiction"); }
  return SITE_GENRES.filter((g) => out.has(g));
}

/**
 * Looks up one ISBN. Returns
 *  { status: "ok"|"not-found", fields, sources, descriptionSources, coverCandidates, warnings }
 * Throws TransientError when every source failed for network/rate-limit reasons.
 */
export async function lookupIsbn(isbn, { title: docTitle, cacheDir, googleApiKey = process.env.GOOGLE_BOOKS_API_KEY } = {}) {
  const cacheFile = cacheDir ? path.join(cacheDir, `${isbn}.json`) : null;
  if (cacheFile) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, "utf8"));
      if (Date.now() - Date.parse(cached.retrievedAt) < CACHE_DAYS * 864e5) return cached.result;
    } catch { /* no cache */ }
  }
  const retrievedAt = new Date().toISOString();
  const results = [];
  let transient = 0;
  for (const fn of [openLibrary, googleBooks]) {
    try {
      const r = await fn(isbn, googleApiKey);
      if (r) results.push(r);
    } catch (err) {
      if (err instanceof TransientError) transient++; else throw err;
    }
  }
  if (!results.length && transient) throw new TransientError("book lookup services unavailable");

  const warnings = [];
  // Wrong-edition / wrong-ISBN guard: metadata title must resemble the document's title.
  const usable = results.filter((r) => {
    if (!docTitle || !r.title) return true;
    const ok = jaccard(docTitle, `${r.title} ${r.subtitle || ""}`) >= 0.34 || jaccard(docTitle, r.title) >= 0.34;
    if (!ok) warnings.push(`${r.name} lists this ISBN as "${r.title}", which doesn't match the order. Check the ISBN.`);
    return ok;
  });
  const pick = (k) => usable.map((r) => r[k]).find((v) => v && (!Array.isArray(v) || v.length)) || null;
  const title = pick("title");
  const subtitle = pick("subtitle");
  const result = {
    status: usable.length ? "ok" : "not-found",
    fields: usable.length ? {
      title: title ? (subtitle && (title.length + subtitle.length) < 110 ? `${title}: ${subtitle}` : title) : null,
      authors: pick("authors") || [],
      publisher: pick("publisher"),
      publicationDate: pick("publicationDate"),
      pageCount: pick("pageCount"),
      format: pick("format"),
      language: pick("language"),
      categories: [...new Set(usable.flatMap((r) => r.categories))].slice(0, 30),
    } : null,
    sources: results.map((r) => ({ name: r.name, url: r.url, retrievedAt, used: usable.includes(r) })),
    descriptionSources: usable.filter((r) => r.description && r.description.length >= 120).map((r) => ({ name: r.name, url: r.url, text: r.description })),
    coverCandidates: [
      ...usable.flatMap((r) => r.coverUrls.map((url) => ({ name: r.name, url }))),
      // Distributor scan by ISBN — the source that resolved most missing covers last time.
      { name: "Bookshop.org (Ingram)", url: `https://images-us.bookshop.org/ingram/${isbn}.jpg` },
    ],
    warnings,
    retrievedAt,
  };
  if (cacheFile) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(cacheFile, JSON.stringify({ retrievedAt, result }, null, 2));
  }
  return result;
}
