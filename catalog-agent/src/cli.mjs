#!/usr/bin/env node
// Off the Page catalog agent.
//
//   node src/cli.mjs run [--dry-run]            process uploads, apply approvals, open/update the PR
//   node src/cli.mjs checkup [--dry-run]        compare historical orders with the catalog (never changes stock)
//   node src/cli.mjs descriptions [--dry-run]   queue better descriptions for live books with thin ones
//   node src/cli.mjs setup-sheet                format the review sheet (tabs, dropdowns, colours)
//   node src/cli.mjs undo <changeId>            reverse one applied change in this checkout (then commit + PR)
//   node src/cli.mjs retry [ref]                retry failed uploads/items (all, or one Ref from the sheet)
//   node src/cli.mjs status                     print the last run summary
//
// Local mode (no Google, no git): add  --local <inboxFolder> [--state <dir>] [--checkup <folder>]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline } from "./pipeline.mjs";
import { createAi } from "./ai.mjs";
import { localSource, localStore } from "./stores/local.mjs";
import { serviceAccountAuth } from "./google/auth.mjs";
import { driveSource } from "./google/drive.mjs";
import { sheetStore } from "./google/sheets.mjs";
import { gitPublisher } from "./publish/git.mjs";
import { localPublisher, copySiteParts } from "./publish/local.mjs";
import { openSite } from "./site/catalog.mjs";
import { log, safeError } from "./log.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const agentDir = path.resolve(here, "..");
const repoDir = path.resolve(agentDir, "..");

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) { args[k] = next; i++; } else args[k] = true;
    } else args._.push(a);
  }
  return args;
}

async function loadConfig() {
  const cfg = JSON.parse(await readFile(path.join(agentDir, "config.json"), "utf8"));
  cfg.cacheDir = process.env.CATALOG_CACHE_DIR || path.join(agentDir, ".cache");
  // Environment overrides (GitHub repository variables), so ids don't need a commit.
  cfg.google.uploadsFolderId = process.env.OTP_UPLOADS_FOLDER_ID || cfg.google.uploadsFolderId;
  cfg.google.checkupFolderId = process.env.OTP_CHECKUP_FOLDER_ID || cfg.google.checkupFolderId;
  cfg.google.spreadsheetId = process.env.OTP_SHEET_ID || cfg.google.spreadsheetId;
  if (process.env.CATALOG_AGENT_PAUSED === "true") cfg.paused = true;
  return cfg;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || "run";
  const config = await loadConfig();
  const ai = createAi();

  if (["run", "checkup", "descriptions"].includes(cmd) && config.paused && !args.force) {
    log.info("Paused (config.json \"paused\": true or CATALOG_AGENT_PAUSED=true). Nothing done.");
    return;
  }

  if (args.local) {
    // ---- Local mode: folder in, local state + HTML report out, sandbox copy of the site ----
    const stateDir = path.resolve(args.state || path.join(agentDir, ".state"));
    const store = localStore(stateDir);
    const liveDir = path.join(stateDir, "site-live");
    try { await readFile(path.join(liveDir, "data", "books.json")); } catch { await copySiteParts(repoDir, liveDir); }
    const publisher = localPublisher({ liveDir, branchDir: path.join(stateDir, "site-branch"), repoDir, previewUrl: config.previewUrl, liveUrl: config.liveUrl });
    if (cmd === "merge-local") { await publisher.merge(); log.info("Local branch merged into local live copy."); return; }
    if (cmd === "retry") return retry(store, args._[1]);
    const res = await runPipeline({
      source: cmd === "checkup" ? null : localSource(path.resolve(args.local)),
      checkupSource: cmd === "checkup" ? localSource(path.resolve(args.checkup || args.local)) : null,
      store, ai, config: { ...config, backfillDescriptions: cmd === "descriptions" || config.backfillDescriptions },
      publisher, mode: cmd === "checkup" ? "reconcile" : cmd === "descriptions" ? "descriptions" : "process",
      options: { apply: !args["dry-run"], dryRun: Boolean(args["dry-run"]) },
    });
    log.info(`Report: ${path.join(stateDir, "review.html")}`);
    if (res.checkup) log.info(res.checkup.summary);
    return;
  }

  // ---- Connected mode: Drive + Sheet + GitHub ----
  if (cmd === "undo") return undo(args._[1], args);
  const keyJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!keyJson) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not set (see catalog-agent/README.md → Setup).");
  if (!config.google.spreadsheetId) throw new Error("No review sheet configured (OTP_SHEET_ID).");
  const auth = serviceAccountAuth(keyJson);
  const store = sheetStore({ auth, spreadsheetId: config.google.spreadsheetId });

  if (cmd === "setup-sheet") { await store.setup(); log.info("Review sheet formatted."); return; }
  if (cmd === "retry") return retry(store, args._[1]);
  if (cmd === "status") { const s = await store.load(); console.log(JSON.stringify(s.meta?.lastRun || {}, null, 2)); return; }

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if ((!token || !repo) && !args["dry-run"]) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required (they're set automatically in GitHub Actions).");
  let publisher;
  if (args["dry-run"]) {
    // Dry run: read Drive for real, but apply into a throwaway copy — no git, no sheet writes.
    const tmp = path.join(agentDir, ".state", "dry-run");
    await copySiteParts(repoDir, path.join(tmp, "site-live"));
    publisher = localPublisher({ liveDir: path.join(tmp, "site-live"), branchDir: path.join(tmp, "site-branch"), repoDir, previewUrl: config.previewUrl, liveUrl: config.liveUrl });
  } else {
    publisher = gitPublisher({ repoDir, baseBranch: config.baseBranch, workBranch: config.workBranch, repo, token, liveUrl: config.liveUrl, previewUrl: config.previewUrl });
  }
  if (!ai) log.warn("ANTHROPIC_API_KEY not set: screenshots/PDFs will wait, and no descriptions will be written.");

  const mode = cmd === "checkup" ? "reconcile" : cmd === "descriptions" ? "descriptions" : "process";
  const res = await runPipeline({
    source: config.google.uploadsFolderId ? driveSource({ auth, folderId: config.google.uploadsFolderId }) : null,
    checkupSource: cmd === "checkup" && config.google.checkupFolderId ? driveSource({ auth, folderId: config.google.checkupFolderId }) : null,
    store: args["dry-run"] ? localStore(path.join(agentDir, ".state", "dry-run")) : store,
    ai, config: { ...config, backfillDescriptions: mode === "descriptions" || config.backfillDescriptions },
    publisher, mode,
    options: { apply: true, dryRun: Boolean(args["dry-run"]) },
  });
  if (res.summary.errors) process.exitCode = 1; // shows as a failed run in Actions so Noah gets notified
}

async function retry(store, ref) {
  const s = await store.load();
  let n = 0;
  for (const [id, f] of s.files) {
    if ((ref ? id === ref || f.name === ref : f.status !== "Processed") && f.done && f.status !== "Processed") { f.done = false; f.attempts = 0; n++; }
  }
  for (const [id, it] of s.items) {
    if (ref ? id === ref : it.status === "Couldn't process" || it.enrich?.lastError) {
      it.enrich = { attempts: 0, pending: true, lastError: null };
      it.cover = it.cover?.status === "missing" ? null : it.cover;
      n++;
    }
  }
  await store.save({ ...s, links: {}, checkup: null, logEvents: [] });
  log.info(`Marked ${n} upload(s)/item(s) to retry on the next run.`);
}

async function undo(changeId, args) {
  if (!changeId) throw new Error("Usage: undo <changeId>  (find it in data/catalog-changes.jsonl or the PR)");
  const site = await openSite(repoDir);
  const ch = site.changes.find((c) => c.changeId === changeId);
  if (ch?.kind !== "add" && (ch?.after?.stockCount ?? 0) > (ch?.before?.stockCount ?? 0) && !args["never-sold-online"]) {
    throw new Error("This would lower a count. The store ignores that once the book has sold online, and the next restock would go missing. Use the SQL under \"Correcting stock\" in the website's README. If the SQL changes 0 rows, the book has never sold online: run this again with --never-sold-online.");
  }
  const res = site.revert(changeId, { reason: "undone by Noah" });
  if (res.skipped) { log.info("That change was already undone."); return; }
  await site.save();
  log.info(`Undone in this checkout: ${changeId}. Commit data/ and open a PR into the live branch to publish the undo.`);
}

main().catch((err) => {
  log.error(safeError(err));
  process.exitCode = 1;
});
