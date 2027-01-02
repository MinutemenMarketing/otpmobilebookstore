// Test fixtures. Every fictional book here is titled "FIXTURE …" and uses a 979-8-99… ISBN.
// They exist only in temporary folders — never in the real catalog.
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { sha256 } from "../src/text.mjs";
import { pacing, setFetch } from "../src/metadata/index.mjs";
import { setCoverFetch } from "../src/covers.mjs";
import { localSource, localStore } from "../src/stores/local.mjs";
import { localPublisher, copySiteParts, removeSandbox } from "../src/publish/local.mjs";
import { runPipeline } from "../src/pipeline.mjs";
import { log } from "../src/log.mjs";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
log.quiet = true;
pacing.scale = 0.01;

/** Valid ISBN-13 from a 12-digit stem. */
export function isbn(stem12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(stem12[i]) * (i % 2 === 0 ? 1 : 3);
  return stem12 + ((10 - (sum % 10)) % 10);
}

export const FX = {
  atlasPb: isbn("979899990001"),
  atlasHc: isbn("979899990002"),
  orchard: isbn("979899990003"),
  noCover: isbn("979899990004"),
  smallCover: isbn("979899990005"),
  lookupFails: isbn("979899990006"),
  noSource: isbn("979899990007"),
  lionHc: isbn("979899990008"),
  missingFromSite: isbn("979899990009"),
  // Real book already on the site (sandbox copy only): The Lion Women of Tehran, paperback, stock 3.
  lionPb: "9781668036594",
};

const LONG_DESC = (t) =>
  `${t} follows a retired cartographer named Imelda who inherits a lighthouse on a foggy northern coast. ` +
  "While restoring its lamp room she discovers hand-drawn charts of islands that appear on no official map, and sets out with her estranged nephew to learn who drew them and why the village keeps them secret.";

/** Fictional metadata per ISBN (what Open Library would return). */
export const METADATA = {
  [FX.atlasPb]: { title: "FIXTURE The Lantern Keeper's Atlas", authors: ["Fixture Author One"], physical_format: "Paperback", desc: LONG_DESC("FIXTURE The Lantern Keeper's Atlas"), subjects: ["Fiction", "Historical fiction"], cover: 600 },
  [FX.atlasHc]: { title: "FIXTURE The Lantern Keeper's Atlas", authors: ["Fixture Author One"], physical_format: "Hardcover", desc: LONG_DESC("FIXTURE The Lantern Keeper's Atlas"), subjects: ["Fiction"], cover: 700 },
  [FX.orchard]: { title: "FIXTURE Orchard of Small Hours", authors: ["Fixture Author Two"], physical_format: "Paperback", desc: LONG_DESC("FIXTURE Orchard of Small Hours"), subjects: ["Mystery fiction"], cover: 650 },
  [FX.noCover]: { title: "FIXTURE A Book Without Pictures", authors: ["Fixture Author Three"], physical_format: "Paperback", desc: LONG_DESC("FIXTURE A Book Without Pictures"), subjects: ["Fiction"], cover: null },
  [FX.smallCover]: { title: "FIXTURE Tiny Cover Tales", authors: ["Fixture Author Four"], physical_format: "Paperback", desc: LONG_DESC("FIXTURE Tiny Cover Tales"), subjects: ["Juvenile fiction"], cover: 120 },
  [FX.noSource]: { title: "FIXTURE Nothing Much Known", authors: ["Fixture Author Five"], physical_format: "Paperback", desc: null, subjects: [], cover: 600 },
  [FX.lionHc]: { title: "The Lion Women of Tehran", authors: ["Marjan Kamali"], physical_format: "Hardcover", desc: LONG_DESC("FIXTURE Lion hardcover"), subjects: ["Fiction"], cover: 600 },
  [FX.missingFromSite]: { title: "FIXTURE The Missing Listing", authors: ["Fixture Author Six"], physical_format: "Hardcover", desc: LONG_DESC("FIXTURE The Missing Listing"), subjects: ["Fiction"], cover: 600 },
};

export const network = { failIsbns: new Set(), calls: 0 };

async function jpeg(width) {
  return sharp({ create: { width, height: Math.round(width * 1.5), channels: 3, noise: { type: "gaussian", mean: 128, sigma: 50 } } }).jpeg().toBuffer();
}

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

export function installNetworkMocks() {
  setFetch(async (url) => {
    network.calls++;
    const u = String(url);
    const m = u.match(/openlibrary\.org\/isbn\/(\d+)\.json/);
    if (m) {
      if (network.failIsbns.has(m[1])) throw new Error("ECONNRESET (simulated)");
      const md = METADATA[m[1]];
      if (!md) return json({ error: "notfound" }, 404);
      return json({ key: `/books/OL${m[1]}M`, title: md.title, authors: [{ key: `/authors/A${m[1]}` }], physical_format: md.physical_format, publishers: ["Fixture Press"], publish_date: "2025", number_of_pages: 320, languages: [{ key: "/languages/eng" }], covers: md.cover ? [Number(m[1].slice(-6))] : [], works: [{ key: `/works/W${m[1]}` }] });
    }
    const a = u.match(/\/authors\/A(\d+)\.json/);
    if (a) return json({ name: METADATA[a[1]].authors[0] });
    const w = u.match(/\/works\/W(\d+)\.json/);
    if (w) return json({ description: METADATA[w[1]].desc || undefined, subjects: METADATA[w[1]].subjects });
    if (u.includes("googleapis.com/books")) {
      const i = u.match(/isbn:(\d+)/)[1];
      if (network.failIsbns.has(i)) throw new Error("ETIMEDOUT (simulated)");
      return json({ totalItems: 0 });
    }
    return json({}, 404);
  });
  setCoverFetch(async (url) => {
    const u = String(url);
    const id = u.match(/b\/id\/(\d+)-L/);
    if (id) {
      const isbnFull = Object.keys(METADATA).find((k) => k.endsWith(id[1]));
      const md = METADATA[isbnFull];
      if (!md?.cover) return new Response("", { status: 404 });
      return new Response(await jpeg(md.cover), { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    return new Response("not found", { status: 404 }); // Bookshop/Ingram: nothing in tests
  });
}

/** Mock AI: document reads are looked up by file hash; descriptions are paraphrased deterministically. */
export function mockAi() {
  const reads = new Map();
  const ai = {
    model: "mock",
    calls: { extract: 0, describe: 0, cover: 0 },
    register(buf, response) { reads.set(sha256(buf), response); },
    async extractLines(input) {
      ai.calls.extract++;
      const key = sha256(input.data || Buffer.from(input.text || ""));
      if (!reads.has(key)) return { document: { readable: false, documentType: "unknown", supplier: null, orderNumber: null, orderDate: null, notes: null }, lines: [] };
      return structuredClone(reads.get(key));
    },
    async draftDescription(facts) {
      ai.calls.describe++;
      if (!facts.sources.length) return { status: "insufficient", description: null, reason: "no source" };
      return { status: "ok", description: `Imelda, a retired mapmaker, takes over an old lighthouse and finds charts of islands nobody else seems to know. Together with her nephew, she tries to learn who made them and why the nearby village would rather they stayed hidden — a quiet, atmospheric story about family, memory, and the places we leave off the map.`, reason: null };
    },
    async checkCover() { ai.calls.cover++; return { showsBookCover: true, titleMatches: "yes", authorMatches: "yes", obstructed: false, note: null }; },
  };
  return ai;
}

export function line(o) {
  return { title: null, author: null, isbn: null, sku: null, format: null, edition: null, qtyOrdered: null, qtyShipped: null, qtyReceived: null, lineStatus: "unknown", unitCost: null, suggestedRetail: null, sellingPrice: null, isBook: true, nonBookReason: null, page: 1, rowHint: null, confidence: 0.95, ...o };
}

export function orderDoc(orderNumber, lines, extra = {}) {
  return { document: { readable: true, documentType: "invoice", supplier: "Fixture Book Distributors", orderNumber, orderDate: "2026-12-01", notes: null, ...extra }, lines };
}

/** Minimal valid single-page PDF with a real text layer. */
export function makePdf(textLines) {
  const esc = (s) => s.replace(/[()\\]/g, "");
  const content = `BT /F1 10 Tf 40 760 Td 14 TL ${textLines.map((l) => `(${esc(l)}) '`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export async function screenshot(seed) {
  return sharp({ create: { width: 400 + seed, height: 800, channels: 3, background: { r: seed % 255, g: 200, b: 220 } } }).png().toBuffer();
}

/** A sandbox: inbox folder, state folder, live + branch copies of the real catalog. */
export async function sandbox() {
  const root = await mkdtemp(path.join(os.tmpdir(), "otp-agent-test-"));
  const dirs = { root, inbox: path.join(root, "inbox"), checkup: path.join(root, "checkup"), state: path.join(root, "state"), live: path.join(root, "live"), branch: path.join(root, "branch") };
  await mkdir(dirs.inbox, { recursive: true });
  await mkdir(dirs.checkup, { recursive: true });
  await copySiteParts(REPO, dirs.live);
  const liveFlags = {};
  const publisher = localPublisher({ liveDir: dirs.live, branchDir: dirs.branch, repoDir: REPO, live: liveFlags });
  const ai = mockAi();
  const store = localStore(dirs.state);
  const config = { liveUrl: "https://live.example.invalid", previewUrl: "https://preview.example.invalid", pricing: { useSuggestedRetail: false }, maxEnrichPerRun: 50, cacheDir: path.join(root, "cache") };
  const sb = {
    dirs, publisher, ai, store, config, liveFlags,
    async put(name, data) { await writeFile(path.join(dirs.inbox, name), data); },
    async putCheckup(name, data) { await writeFile(path.join(dirs.checkup, name), data); },
    async run(mode = "process", options = {}) {
      return runPipeline({
        source: mode === "reconcile" ? null : localSource(dirs.inbox),
        checkupSource: mode === "reconcile" ? localSource(dirs.checkup) : null,
        store, ai: options.ai === undefined ? ai : options.ai, config: { ...config, backfillDescriptions: mode === "descriptions" }, publisher, mode, options,
      });
    },
    async rows() { return JSON.parse(await readFile(path.join(dirs.state, "review.json"), "utf8")); },
    async row(pred) { return (await sb.rows()).find(pred); },
    /** Simulates Mandy editing the sheet: changes = { price: "19.99", decision: "Approve", ... } */
    async edit(pred, changes) {
      const rows = await sb.rows();
      const r = rows.find(pred);
      if (!r) throw new Error("row not found");
      Object.assign(r, changes);
      await writeFile(path.join(dirs.state, "review.json"), JSON.stringify(rows, null, 2));
    },
    async liveBooks() { return JSON.parse(await readFile(path.join(dirs.live, "data", "books.json"), "utf8")); },
    async branchBooks() { return JSON.parse(await readFile(path.join(dirs.branch, "data", "books.json"), "utf8")); },
    async cleanup() { await removeSandbox(dirs.live); await removeSandbox(dirs.branch); await rm(root, { recursive: true, force: true }); },
  };
  return sb;
}
