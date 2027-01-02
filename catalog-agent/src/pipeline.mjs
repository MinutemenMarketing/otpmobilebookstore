// One run of the workflow:
//   1. read new uploads -> extract lines -> merge into durable items
//   2. look up book details, covers, descriptions (cached; bounded per run)
//   3. read people's edits/decisions -> build proposals -> statuses
//   4. rebuild the review branch from the live branch and apply every approved, unmerged item
//   5. validate, push, open/update the pull request (never merges)
//   6. verify preview builds and live publication; only then say "Published"
//   7. write the review sheet and state
// Each file and each item is processed in its own try/catch: one failure never undoes the rest.
import { extractFile, ExtractError } from "./extract/index.mjs";
import { mergeExtraction, buildProposal, decide, descriptionItem, applyEdits, STATUS, isThinSynopsis } from "./items.mjs";
import { matchLine } from "./match.mjs";
import { lookupIsbn, mapGenres, TransientError } from "./metadata/index.mjs";
import { findCover } from "./covers.mjs";
import { draftDescription } from "./describe.mjs";
import { openSite, ApplyError } from "./site/catalog.mjs";
import { log, safeError } from "./log.mjs";
import { sha256 } from "./text.mjs";
import path from "node:path";

const MAX_FILE_ATTEMPTS = 3;
const MAX_ENRICH_ATTEMPTS = 3;

export async function runPipeline({ source, checkupSource = null, store, ai, config, publisher, mode = "process", options = {} }) {
  const apply = options.apply !== false;
  const cacheDir = config.cacheDir;
  const state = await store.load();
  const { items, files } = state;
  const meta = state.meta || {};
  const summary = { filesProcessed: 0, filesFailed: 0, itemsNew: 0, applied: 0, published: 0, errors: 0 };

  // ---- 0. Fresh working copy: live branch + nothing else ------------------------------------
  const repoDir = await publisher.prepareBranch();
  const site = await openSite(repoDir);

  // ---- 1. Uploads -------------------------------------------------------------------------
  const ingest = async (src, ingestMode) => {
    if (!src) return;
    let list = [];
    try {
      list = await src.listFiles();
    } catch (err) {
      log.error("could not list uploads", { error: safeError(err) });
      summary.errors++;
      return;
    }
    for (const file of list) {
      const prev = files.get(file.id);
      if (prev && prev.md5 === file.md5 && (prev.done || prev.attempts >= MAX_FILE_ATTEMPTS)) continue;
      const rec = { ...(prev || {}), id: file.id, name: file.name, link: file.link, modifiedTime: file.modifiedTime, md5: file.md5, mode: ingestMode, attempts: prev && prev.md5 === file.md5 ? prev.attempts || 0 : 0 };
      // Exact same bytes as an upload we already processed: nothing new to read.
      const twin = [...files.values()].find((f) => f.id !== file.id && f.md5 === file.md5 && f.done && f.mode === ingestMode);
      if (twin) {
        Object.assign(rec, { done: true, status: "Processed", booksFound: 0, userMessage: `Same file as "${twin.name}" — already counted.` });
        files.set(file.id, rec);
        continue;
      }
      rec.attempts++;
      try {
        const data = await src.download(file);
        const extraction = await extractFile({ name: file.name, mimeType: file.mimeType, data }, { ai });
        rec.contentHash = sha256(data).slice(0, 24);
        const merged = mergeExtraction({ items, file: { ...file, contentHash: rec.contentHash }, extraction, mode: ingestMode, stock: config.stock });
        const found = merged.created.length + merged.updated.length + merged.corrections.length;
        const parts = [];
        if (merged.ignored) parts.push(`${merged.ignored} already counted from another upload`);
        if (merged.nonBook) parts.push(`${merged.nonBook} non-book line${merged.nonBook === 1 ? "" : "s"} ignored (shipping, tax, etc.)`);
        if (merged.updated.length) parts.push(`${merged.updated.length} updated from this newer copy`);
        if (merged.corrections.length) parts.push(`${merged.corrections.length} correction${merged.corrections.length === 1 ? "" : "s"} to review`);
        if (!extraction.document.readable || (!extraction.lines.length)) {
          Object.assign(rec, { done: true, status: STATUS.FAILED, booksFound: 0, userMessage: "We couldn't find any books in this file. Try a clearer screenshot or the original PDF." });
          summary.filesFailed++;
        } else {
          Object.assign(rec, { done: true, status: "Processed", booksFound: found, userMessage: parts.join("; ") });
          summary.filesProcessed++;
          summary.itemsNew += merged.created.length;
        }
        log.info("file processed", { file: sha256(file.id).slice(0, 8), books: found, nonBook: merged.nonBook });
      } catch (err) {
        const permanent = err instanceof ExtractError ? err.permanent : false;
        const exhausted = rec.attempts >= MAX_FILE_ATTEMPTS;
        Object.assign(rec, {
          done: permanent || exhausted,
          status: permanent || exhausted ? STATUS.FAILED : "Waiting to retry",
          userMessage: err instanceof ExtractError ? err.userMessage : exhausted ? "We tried several times and couldn't read this file. Noah will take a look." : "Temporary problem — will retry automatically.",
          lastError: safeError(err),
        });
        if (rec.done) summary.filesFailed++;
        log.warn("file not processed", { file: sha256(file.id).slice(0, 8), permanent, error: safeError(err) });
      }
      files.set(file.id, rec);
    }
  };
  await ingest(source, "process");
  await ingest(checkupSource, "reconcile");

  // ---- 1b. Description backfill for live books with thin descriptions ---------------------
  if (mode === "descriptions" || config.backfillDescriptions) {
    let added = 0;
    for (const b of site.books) {
      if (added >= (config.backfillLimit ?? 15)) break;
      if (b.status !== "published" || !b.isbn || !isThinSynopsis(b.synopsis)) continue;
      const it = descriptionItem(b);
      if (items.has(it.id)) continue;
      items.set(it.id, it);
      added++;
    }
    if (added) log.info("description checks queued", { count: added });
  }

  // ---- 2. People's edits ----------------------------------------------------------------
  const edits = await store.readEdits();
  for (const item of items.values()) applyEdits(item, edits.get(item.id));

  // ---- 3. Merged / undone detection from the live branch's change log ---------------------
  for (const item of items.values()) {
    const active = site.activeChangesFor(item.id);
    const undone = site.changes.some((c) => c.kind === "revert" && c.itemId === item.id);
    if (active.length) {
      item.merged = item.merged || { changeId: active[active.length - 1].changeId, at: new Date().toISOString() };
      item.applied = { changeId: active[active.length - 1].changeId, slug: site.find(active[active.length - 1].bookId)?.slug || item.applied?.slug };
    } else if (item.merged && undone) {
      item.merged = null; item.published = null; item.applied = null;
      item.decision = "Skip"; item.undone = true;
      item.flags.push("This change was undone on the site.");
    } else if (item.merged) {
      item.merged = null; item.published = null; // no longer in the live branch's log
    }
    if (!item.merged) item.applied = null; // re-applied below if still approved
  }

  // ---- 4. Enrichment (bounded per run) ----------------------------------------------------
  let budget = config.maxEnrichPerRun ?? 40;
  for (const item of [...items.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const needsRetry = item.description?.retry && item.description.status === "failed";
    if (item.merged || (!item.enrich.pending && !needsRetry && !(item.edits.isbn && item.edits.isbn !== "invalid" && item.edits.isbn !== item.metadata?.isbn))) continue;
    if (budget-- <= 0) break;
    try {
      await enrich(item, { site, ai, cacheDir });
    } catch (err) {
      item.enrich.attempts++;
      item.enrich.lastError = safeError(err);
      if (item.enrich.attempts >= MAX_ENRICH_ATTEMPTS) {
        item.enrich.pending = false;
        item.flags.push("We couldn't look up this book's details. You can still fill in the missing info.");
      }
      log.warn("enrichment failed", { item: item.id, attempt: item.enrich.attempts, error: safeError(err) });
    }
  }

  // ---- 5. Proposals and statuses -------------------------------------------------------------
  for (const item of items.values()) {
    if (!item.merged) buildProposal(item, site, config);
    decide(item);
  }

  // ---- 6. Apply approved items to the review branch -------------------------------------------
  const appliedThisRun = [];
  if (apply) {
    const toApply = [...items.values()].filter((i) => i.readyToApply).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const item of toApply) {
      try {
        const res = await site.apply(item);
        if (res.change) appliedThisRun.push({ item, change: res.change });
      } catch (err) {
        item.readyToApply = false;
        item.status = STATUS.NEEDS;
        item.notes.unshift(err instanceof ApplyError ? err.message : "Something went wrong preparing this book — Noah will check.");
        if (!(err instanceof ApplyError)) { summary.errors++; log.error("apply failed", { item: item.id, error: safeError(err) }); }
      }
    }
    // Site checks: anything that fails is taken back out, the rest continue.
    let problems = await site.validate();
    for (const p of problems) {
      const hit = appliedThisRun.find(({ change }) => p.key.includes(change.bookId));
      if (!hit || hit.reverted) continue;
      site.revert(hit.change.changeId, { reason: "failed site checks" });
      site.changes = site.changes.filter((c) => c.reverts !== hit.change.changeId && c.changeId !== hit.change.changeId);
      site.newChanges = site.newChanges.filter((c) => c.reverts !== hit.change.changeId && c.changeId !== hit.change.changeId);
      hit.reverted = true;
      hit.item.status = STATUS.FAILED;
      hit.item.notes.unshift(`Didn't pass the website's checks: ${p.message}.`);
    }
    problems = await site.validate();
    if (problems.length) throw new Error(`catalog failed validation: ${problems.map((p) => p.message).join("; ")}`);

    const kept = appliedThisRun.filter((a) => !a.reverted);
    try {
      const pushed = await publisher.publishBranch({
        site,
        adds: kept.filter((a) => a.change.kind === "add"),
        updates: kept.filter((a) => a.change.kind !== "add"),
        dryRun: options.dryRun,
      });
      for (const { item, change } of kept) {
        item.applied = { changeId: change.changeId, slug: site.find(change.bookId)?.slug, at: change.appliedAt };
        item.status = STATUS.APPROVED;
      }
      meta.preview = pushed?.preview || meta.preview || null;
      summary.applied = kept.length;
    } catch (err) {
      summary.errors++;
      log.error("could not update the review branch", { error: safeError(err) });
      for (const { item } of kept) item.notes.unshift("Couldn't update the preview — will retry next run.");
    }
  }

  // ---- 7. Verification --------------------------------------------------------------------
  try {
    const previewState = await publisher.previewState(meta.preview);
    if (previewState) meta.preview = { ...meta.preview, ...previewState };
    for (const item of items.values()) {
      if (item.status !== STATUS.APPROVED || item.merged) continue;
      if (meta.preview?.state === "failure") item.notes.unshift("The preview didn't build — Noah will look at it.");
    }
    for (const item of items.values()) {
      if (!item.merged || item.published) continue;
      const v = await publisher.verifyLive(item, site);
      if (v.ok) { item.published = { at: new Date().toISOString() }; item.status = STATUS.PUBLISHED; summary.published++; }
      else if (v.note) item.notes.unshift(v.note);
    }
  } catch (err) {
    log.warn("verification skipped", { error: safeError(err) });
  }

  meta.lastRun = { at: new Date().toISOString(), mode, ...summary };
  const links = { previewUrl: meta.preview?.url || config.previewUrl || null, liveUrl: config.liveUrl };
  const checkup = buildCheckup(items, files);
  await store.save({ items, files, meta, links, checkup, logEvents: log.events() });
  log.info("run complete", summary);
  return { summary, items, files, meta, site, checkup };
}

async function enrich(item, { site, ai, cacheDir }) {
  const L = item.line || {};
  const isbn = item.edits.isbn && item.edits.isbn !== "invalid" ? item.edits.isbn : L.isbn13;
  if (item.kind !== "description") item.match = matchLine({ ...L, isbn13: isbn }, site.books);
  const targetsExisting = item.kind === "correction" || ["existing-edition", "fill-isbn"].includes(item.match?.type);
  const book = item.kind === "description" ? site.find(item.bookId) : null;

  if (!isbn || (item.kind !== "description" && item.match?.type === "existing-edition" && site.find(item.match.bookId)?.cover)) {
    item.metadata = item.metadata || null;
    item.enrich.pending = false;
    return; // restocks of an existing edition keep the site's own data; nothing to look up
  }

  let md;
  try {
    md = await lookupIsbn(isbn, { title: L.title, cacheDir: cacheDir && path.join(cacheDir, "metadata") });
  } catch (err) {
    if (err instanceof TransientError) throw err;
    throw err;
  }
  item.metadata = md.fields
    ? { isbn, status: md.status, fields: md.fields, genres: mapGenres(md.fields.categories, md.fields.title || ""), sources: md.sources, warnings: md.warnings }
    : { isbn, status: md.status, fields: null, genres: [], sources: md.sources, warnings: md.warnings };
  if (md.status === "not-found") item.flags.push("We couldn't find this ISBN in the book databases. Double-check it, or fill in the details yourself.");

  const needsCover = item.kind === "description" ? !book?.cover : !targetsExisting || !site.find(item.match?.bookId)?.cover;
  if (needsCover && !item.cover) {
    const title = md.fields?.title || book?.title || L.title;
    const author = md.fields?.authors?.[0] || book?.author || L.author;
    item.cover = await findCover({ isbn, title, author, candidates: md.coverCandidates, cacheDir: cacheDir && path.join(cacheDir, "covers"), ai });
  }

  const needsDescription = item.kind === "description" || !targetsExisting;
  if (needsDescription) {
    item.description = await draftDescription({
      ai,
      previous: item.description,
      facts: {
        title: md.fields?.title || book?.title || L.title,
        author: md.fields?.authors?.join(", ") || book?.author || L.author,
        format: L.format,
        publisher: md.fields?.publisher,
        publicationDate: md.fields?.publicationDate,
        categories: md.fields?.categories?.slice(0, 8),
        sources: md.descriptionSources,
      },
    });
  }
  item.enrich.pending = false;
  item.enrich.lastError = null;
}

/** Plain-language check-up report for the historical reconciliation. */
export function buildCheckup(items, files) {
  const chk = [...items.values()].filter((i) => i.kind === "reconcile");
  if (!chk.length) return null;
  const by = (t) => chk.filter((i) => i.match?.type === t);
  const docs = [...files.values()].filter((f) => f.mode === "reconcile");
  const dates = chk.map((i) => i.order?.orderDate).filter(Boolean).sort();
  const unreadable = docs.filter((f) => f.status === STATUS.FAILED);
  const counts = {
    documentsChecked: docs.length - unreadable.length,
    documentsUnreadable: unreadable.length,
    booksChecked: chk.length,
    alreadyListed: by("existing-edition").length,
    missing: by("new").length,
    otherEdition: by("other-edition").length,
    needsCheck: by("possible-match").length + by("fill-isbn").length + chk.filter((i) => !i.match).length,
  };
  return {
    counts,
    documents: docs.map((f) => ({ name: f.name, status: f.status, books: f.booksFound ?? 0 })),
    orderDates: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    summary:
      `Checked ${counts.booksChecked} book lines from ${counts.documentsChecked} document(s)` +
      (dates.length ? ` (order dates ${dates[0]} to ${dates[dates.length - 1]})` : "") +
      `. ${counts.alreadyListed} already on the site, ${counts.missing} missing, ${counts.otherEdition} are a different edition of a listed book, ${counts.needsCheck} need a closer look.` +
      (counts.documentsUnreadable ? ` ${counts.documentsUnreadable} document(s) couldn't be read.` : "") +
      " This only covers the documents above — it can't prove nothing else is missing, and it never changes stock counts or removes books.",
  };
}
