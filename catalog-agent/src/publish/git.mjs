// Publishes approved changes as a pull request into the live branch. Never merges.
// - Rebuilds the review branch from the live branch every run (so retries can't double-apply,
//   and skipping an item simply leaves it out).
// - Vercel builds a preview for the branch automatically; its status is read from GitHub.
// - "Published" requires: the change is merged, the production deployment includes it, and
//   the live product page shows it.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { access } from "node:fs/promises";
import path from "node:path";
import { log, safeError } from "../log.mjs";

const run = promisify(execFile);

export function gitPublisher({ repoDir, baseBranch, workBranch, repo, token, liveUrl, previewUrl, fetchFn = fetch }) {
  const git = async (...args) => (await run("git", args, { cwd: repoDir, maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
  const gh = async (method, url, body) => {
    const res = await fetchFn(`https://api.github.com/repos/${repo}${url}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "otp-catalog-agent" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && res.status !== 404) throw new Error(`GitHub ${method} ${url.split("?")[0]} -> ${res.status}`);
    return res.status === 404 ? null : res.json();
  };
  let remoteWorkSha = null;

  return {
    async prepareBranch() {
      await git("fetch", "--quiet", "origin", baseBranch);
      try {
        await git("fetch", "--quiet", "origin", workBranch);
        remoteWorkSha = await git("rev-parse", `origin/${workBranch}`);
      } catch { remoteWorkSha = null; }
      await git("checkout", "--quiet", "-B", workBranch, `origin/${baseBranch}`);
      await git("clean", "-fdq", "--", "data", "tools/originals/catalog", "public/images/catalog");
      return repoDir;
    },

    async publishBranch({ site, adds, updates, dryRun }) {
      await site.save();
      const isbns = [...adds, ...updates].map((a) => a.change.isbn).filter(Boolean);
      const paths = ["data/books.json", "data/catalog-changes.jsonl"];
      for (const isbn of new Set(isbns)) {
        for (const p of [`tools/originals/catalog/${isbn}.jpg`, `public/images/catalog/${isbn}-350.webp`, `public/images/catalog/${isbn}-525.webp`, `public/images/catalog/${isbn}-700.webp`]) {
          try { await access(path.join(repoDir, p)); paths.push(p); } catch { /* not created */ }
        }
      }
      const pending = adds.length + updates.length;
      const pr = (await gh("GET", `/pulls?state=open&head=${repo.split("/")[0]}:${workBranch}&base=${baseBranch}`)) || [];
      if (!pending) {
        if (dryRun) return { preview: null };
        // Nothing waiting: close the review PR (if any) and remove the branch.
        for (const p of pr) {
          await gh("POST", `/issues/${p.number}/comments`, { body: "Everything in this review was either published or skipped. Closing automatically." });
          await gh("PATCH", `/pulls/${p.number}`, { state: "closed" });
        }
        if (remoteWorkSha) await git("push", "--quiet", "origin", "--delete", workBranch).catch(() => {});
        return { preview: null };
      }
      await git("add", "--", ...paths);
      await git("-c", "user.name=OTP Catalog Agent", "-c", "user.email=catalog-agent@users.noreply.github.com", "commit", "--quiet", "-m",
        `Catalog updates for review: ${adds.length} new, ${updates.length} changed`);
      const head = await git("rev-parse", "HEAD");
      // Unchanged since last run? Don't push (avoids a pointless preview rebuild).
      if (remoteWorkSha) {
        const same = await git("diff", "--quiet", remoteWorkSha, head, "--").then(() => true, () => false);
        if (same) return { preview: { sha: remoteWorkSha, url: previewUrl, prUrl: pr[0]?.html_url || null } };
      }
      if (dryRun) return { preview: null };
      await git("push", "--quiet", "--force", "origin", `HEAD:refs/heads/${workBranch}`);
      const body = prBody({ adds, updates, site, previewUrl });
      let prUrl;
      if (pr.length) {
        await gh("PATCH", `/pulls/${pr[0].number}`, { body });
        prUrl = pr[0].html_url;
      } else {
        const created = await gh("POST", "/pulls", { title: "Book catalog updates waiting for review", head: workBranch, base: baseBranch, body });
        prUrl = created?.html_url;
      }
      log.info("review branch updated", { adds: adds.length, updates: updates.length });
      return { preview: { sha: head, url: previewUrl, prUrl, state: "pending" } };
    },

    /** Vercel reports preview builds as GitHub deployments for the commit. */
    async previewState(preview) {
      if (!preview?.sha) return null;
      const deps = (await gh("GET", `/deployments?sha=${preview.sha}&per_page=10`)) || [];
      for (const d of deps) {
        if (/production/i.test(d.environment)) continue;
        const st = ((await gh("GET", `/deployments/${d.id}/statuses?per_page=1`)) || [])[0];
        if (!st) continue;
        return { state: st.state === "success" ? "success" : ["failure", "error"].includes(st.state) ? "failure" : "pending", deploymentUrl: st.environment_url || null };
      }
      return { state: "pending" };
    },

    async verifyLive(item, site) {
      const changeId = item.merged?.changeId;
      if (!changeId) return { ok: false };
      // 1. Which commit on the live branch introduced this change?
      const shas = (await git("log", `origin/${baseBranch}`, "--format=%H", "-S", changeId, "--", "data/catalog-changes.jsonl")).split("\n").filter(Boolean);
      const changeSha = shas[shas.length - 1];
      if (!changeSha) return { ok: false };
      // 2. Is it in the latest successful production deployment?
      const deps = (await gh("GET", `/deployments?environment=Production&per_page=10`)) || [];
      let prodSha = null, failed = false;
      for (const d of deps) {
        const st = ((await gh("GET", `/deployments/${d.id}/statuses?per_page=1`)) || [])[0];
        if (st?.state === "success") { prodSha = d.sha; break; }
        if (["failure", "error"].includes(st?.state) && !failed) failed = d.sha;
      }
      if (!prodSha) return { ok: false, note: failed ? "The live site update failed — Noah will look at it." : "Waiting for the live site to update." };
      try { await git("fetch", "--quiet", "origin", prodSha); } catch { /* usually already present */ }
      const included = await git("merge-base", "--is-ancestor", changeSha, prodSha).then(() => true, () => false);
      if (!included) return { ok: false, note: failed ? "The live site update failed — Noah will look at it." : "Waiting for the live site to update." };
      // 3. Does the live page actually show it?
      const ch = site.changes.find((c) => c.changeId === changeId);
      const book = ch && site.find(ch.bookId);
      if (!book) return { ok: false, note: "Merged, but the book isn't in the live catalog." };
      if (book.status !== "published") return { ok: true }; // saved, intentionally hidden (no price/stock)
      try {
        const res = await fetchFn(`${liveUrl}/product/${book.slug}`, { headers: { "User-Agent": "otp-catalog-agent" }, signal: AbortSignal.timeout(20_000) });
        const html = res.ok ? await res.text() : "";
        const titleShown = html.includes(escapeHtml(book.title)) || html.includes(book.title);
        return res.ok && titleShown ? { ok: true } : { ok: false, note: "Merged, but the live page doesn't show it yet." };
      } catch (err) {
        log.warn("live check failed", { error: safeError(err) });
        return { ok: false, note: "Couldn't reach the live site to confirm — will check again." };
      }
    },
  };
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
}

const money = (c) => (c ? `$${(c / 100).toFixed(2)}` : "—");

export function prBody({ adds, updates, site, previewUrl }) {
  const lines = [
    "Prepared automatically from Mandy's uploads and approvals in the **Book Updates** sheet.",
    "",
    `**Preview:** ${previewUrl || "(see the Vercel check below)"}`,
    "",
    "Merging publishes these to the live site. To leave something out, set its Decision to **Skip** in the sheet and the next run removes it from this PR. Don't edit this branch by hand — it's rebuilt every run.",
    "",
    `### New books (${adds.length})`,
  ];
  if (adds.length) {
    lines.push("| Book | Format | Price | Copies | Cover | Product page |", "|---|---|---|---|---|---|");
    for (const { change: c } of adds) {
      const b = c.after;
      lines.push(`| ${b.title} — ${b.author} | ${b.formats[0].label} | ${money(b.formats[0].priceCents)} | ${b.stockCount} | ${b.cover ? "yes" : "placeholder"} | ${previewUrl ? `${previewUrl}/product/${b.slug}` : `/product/${b.slug}`} |`);
    }
  } else lines.push("_None._");
  lines.push("", `### Changes to books already on the site (${updates.length})`);
  if (updates.length) {
    lines.push("| Book | What changes |", "|---|---|");
    for (const { change: c } of updates) {
      const b = site.find(c.bookId);
      const parts = Object.keys(c.after).filter((k) => k !== "availability" && k !== "demoPricing").map((k) => {
        if (k === "stockCount") return `copies ${c.before[k] ?? 0} → ${c.after[k]}`;
        if (k === "formats") return `price ${money(c.before[k]?.[0]?.priceCents)} → ${money(c.after[k][0].priceCents)}`;
        if (k === "synopsis") return "new description";
        if (k === "cover") return "adds cover";
        if (k === "status") return c.after[k] === "published" ? "starts showing in the shop" : `status → ${c.after[k]}`;
        return k;
      });
      lines.push(`| ${b?.title || c.bookId} | ${parts.join("; ")} |`);
    }
  } else lines.push("_None._");
  lines.push("", "Every change is recorded in `data/catalog-changes.jsonl` (with before/after values) and can be undone with `npm run agent -- undo <changeId>` in `catalog-agent/`.");
  return lines.join("\n");
}
