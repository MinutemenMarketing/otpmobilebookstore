// Local folder + JSON files instead of Drive + Sheets. Used for dry runs, tests, and running
// the workflow on a laptop. The "sheet" is review.json (rows keyed by ref) plus a readable
// review.html report.
import { mkdir, readFile, readdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { sha256 } from "../text.mjs";
import { COLUMNS, itemToRow, sortRows, fileToRow } from "../review.mjs";

export function localSource(inboxDir) {
  return {
    kind: "local",
    async listFiles() {
      let names = [];
      try { names = await readdir(inboxDir); } catch { return []; }
      const out = [];
      for (const name of names.sort()) {
        const p = path.join(inboxDir, name);
        const st = await stat(p);
        if (!st.isFile() || name.startsWith(".")) continue;
        const data = await readFile(p);
        out.push({ id: `local:${name}`, name, mimeType: null, md5: sha256(data).slice(0, 32), modifiedTime: st.mtime.toISOString(), link: null });
      }
      return out;
    },
    async download(file) { return readFile(path.join(inboxDir, file.name)); },
  };
}

export function localStore(stateDir) {
  const f = (n) => path.join(stateDir, n);
  const readJson = async (n, d) => { try { return JSON.parse(await readFile(f(n), "utf8")); } catch { return d; } };
  return {
    kind: "local",
    async load() {
      return {
        items: new Map(Object.entries(await readJson("items.json", {}))),
        files: new Map(Object.entries(await readJson("files.json", {}))),
        meta: await readJson("meta.json", {}),
      };
    },
    /** Editable values per ref, as people left them in the review sheet. */
    async readEdits() {
      const rows = await readJson("review.json", []);
      return new Map(rows.map((r) => [r.ref, r]));
    },
    async save({ items, files, meta, links, checkup, logEvents }) {
      await mkdir(stateDir, { recursive: true });
      await writeFile(f("items.json"), JSON.stringify(Object.fromEntries(items), null, 2));
      await writeFile(f("files.json"), JSON.stringify(Object.fromEntries(files), null, 2));
      await writeFile(f("meta.json"), JSON.stringify(meta, null, 2));
      const rows = sortRows([...items.values()].filter((i) => !i.hidden).map((i) => itemToRow(i, links)));
      await writeFile(f("review.json"), JSON.stringify(rows, null, 2));
      await writeFile(f("review.html"), renderHtml(rows, [...files.values()].map(fileToRow), checkup));
      if (checkup) await writeFile(f("checkup.json"), JSON.stringify(checkup, null, 2));
      await writeFile(f("log.txt"), (logEvents || []).map((e) => `${e.at} ${e.level} ${e.line}`).join("\n"));
    },
  };
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function renderHtml(rows, files, checkup) {
  const head = COLUMNS.map((c) => `<th>${esc(c.header)}</th>`).join("");
  const body = rows.map((r) => `<tr class="s-${esc(r.status).replace(/\W/g, "")}">${COLUMNS.map((c) => {
    if (c.key === "cover") return `<td>${r.cover ? `<img src="${esc(r.cover)}" alt="" height="70">` : ""}</td>`;
    if (c.key === "link") return `<td>${r.link ? `<a href="${esc(r.link)}">open</a>` : ""}</td>`;
    return `<td>${esc(r[c.key])}</td>`;
  }).join("")}</tr>`).join("\n");
  const fileRows = files.map((x) => `<tr><td>${esc(x.file)}</td><td>${esc(x.uploaded)}</td><td>${esc(x.status)}</td><td>${esc(x.found)}</td><td>${esc(x.note)}</td></tr>`).join("");
  const check = checkup ? `<h2>Catalog check-up</h2><p>${esc(checkup.summary)}</p>` : "";
  return `<!doctype html><meta charset="utf-8"><title>Book updates (local preview)</title>
<style>body{font:13px system-ui;margin:16px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:4px;vertical-align:top;text-align:left}th{background:#f3e7cc}
.s-Needsinformation{background:#fff4e0}.s-Readyforreview{background:#eef7ee}.s-Couldntprocess{background:#fde8e8}</style>
<h1>Book updates — local preview</h1><h2>Books</h2><table><tr>${head}</tr>${body}</table>
<h2>Uploads</h2><table><tr><th>File</th><th>Uploaded</th><th>Status</th><th>Books found</th><th>Note</th></tr>${fileRows}</table>${check}`;
}
