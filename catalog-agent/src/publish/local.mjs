// Publisher for dry runs and tests: a "live" folder and a "branch" folder instead of git.
// prepareBranch() copies live -> branch (same rebuild-from-live semantics as the git publisher).
import { cp, mkdir, readFile, rm, symlink, unlink } from "node:fs/promises";
import path from "node:path";
import { openSite } from "../site/catalog.mjs";

const PARTS = ["data", "lib/stock.ts", "tools/catalog-cover.mjs", "tools/originals/catalog", "public/images/catalog"];
const MODULES = "node_modules";

/**
 * The cover tool imports sharp, so each sandbox copy gets a link to the website's installed packages.
 * The link is always removed on its own before a folder is deleted, so a delete never reaches the real packages.
 */
async function linkModules(repoDir, dir) {
  await symlink(path.join(path.resolve(repoDir), MODULES), path.join(dir, MODULES), "junction").catch(() => {});
}
async function removeDir(dir) {
  await unlink(path.join(dir, MODULES)).catch(() => {});
  await rm(dir, { recursive: true, force: true });
}
async function copyDir(from, to, repoDir) {
  await removeDir(to);
  await cp(from, to, { recursive: true, filter: (src) => path.basename(src) !== MODULES });
  await linkModules(repoDir, to);
}

/** Copies just the parts of the website the agent reads/writes into a sandbox folder. */
export async function copySiteParts(fromRepo, toDir) {
  await removeDir(toDir);
  // Covers of books that already have one are never read or rewritten, so leave those hundreds of files behind.
  const books = JSON.parse(await readFile(path.join(fromRepo, "data", "books.json"), "utf8"));
  const covered = new Set(books.filter((b) => b.isbn && b.cover).map((b) => b.isbn));
  const needed = (src) => !covered.has(path.basename(src).slice(0, 13));
  for (const p of PARTS) {
    await mkdir(path.dirname(path.join(toDir, p)), { recursive: true });
    await cp(path.join(fromRepo, p), path.join(toDir, p), { recursive: true, filter: needed }).catch(() => {});
  }
  await linkModules(fromRepo, toDir);
  return toDir;
}

/** Deletes a sandbox folder made by copySiteParts/localPublisher without touching the linked packages. */
export const removeSandbox = removeDir;

export function localPublisher({ liveDir, branchDir, repoDir, previewUrl = "https://preview.example.invalid", liveUrl = "https://live.example.invalid", live = {} }) {
  const modulesFrom = repoDir || path.resolve(import.meta.dirname, "../../..");
  const pub = {
    published: [],
    async prepareBranch() {
      await copyDir(liveDir, branchDir, modulesFrom);
      return branchDir;
    },
    async publishBranch({ site, adds, updates, dryRun }) {
      if (live.failPush) throw new Error("simulated push failure");
      if (!dryRun) await site.save();
      pub.lastPublish = { adds: adds.map((a) => a.change), updates: updates.map((u) => u.change) };
      return { preview: adds.length + updates.length ? { sha: `local-${Date.now()}`, url: previewUrl, state: "pending" } : null };
    },
    async previewState(preview) {
      return preview ? { state: live.previewFails ? "failure" : "success" } : null;
    },
    /** Live = the change is in liveDir's ledger AND the simulated production deploy succeeded. */
    async verifyLive(item) {
      if (live.productionFails) return { ok: false, note: "The live site update failed — Noah will look at it." };
      const liveSite = await openSite(liveDir);
      return liveSite.activeChangesFor(item.id).length ? { ok: true } : { ok: false, note: "Waiting for the live site to update." };
    },
    /** Test helper: "merge the PR" = make the branch the new live state. */
    async merge() {
      await copyDir(branchDir, liveDir, modulesFrom);
    },
    liveUrl,
  };
  return pub;
}
