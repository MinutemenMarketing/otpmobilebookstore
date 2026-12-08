// The review Sheet. Visible tabs: "Books" (Mandy's tab), "Uploads", "Check-up", "How it works".
// Hidden tab "_state" holds the durable item/file records (one row per id) — never row numbers.
import { COLUMNS, EDITABLE, DECISIONS, itemToRow, sortRows, fileToRow } from "../review.mjs";
import { SITE_GENRES } from "../metadata/index.mjs";

const TABS = { books: "Books", uploads: "Uploads", checkup: "Check-up", help: "How it works", state: "_state" };
const STATUS_COLORS = {
  "Needs information": { red: 1, green: 0.95, blue: 0.85 },
  "Ready for review": { red: 0.9, green: 0.97, blue: 0.9 },
  Approved: { red: 0.88, green: 0.93, blue: 1 },
  Published: { red: 0.93, green: 0.93, blue: 0.93 },
  "Couldn't process": { red: 0.99, green: 0.88, blue: 0.88 },
};

/** Text that would be read as a formula (from a document, a title, or a description) is forced to plain text. */
export function safeCell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return v;
  const s = String(v);
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}
const formulaText = (s) => String(s).replace(/"/g, '""');

export function sheetStore({ auth, spreadsheetId }) {
  const api = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
  const call = async (method, url, body) => {
    const res = await auth.gfetch(`${api}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) throw new Error(`Sheets ${method} ${url.split("?")[0]} failed (${res.status}). Is the sheet shared with the service account?`);
    return res.json();
  };
  const getValues = async (range) => (await call("GET", `/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`)).values || [];
  const putValues = async (tab, rows) => {
    await call("POST", `/values/${encodeURIComponent(`${tab}!A:Z`)}:clear`, {});
    if (rows.length) await call("PUT", `/values/${encodeURIComponent(`${tab}!A1`)}?valueInputOption=USER_ENTERED`, { values: rows });
  };
  let editsAtStart = new Map();

  async function readEditsNow() {
    const rows = await getValues(`${TABS.books}!A1:Z`);
    if (!rows.length) return new Map();
    const header = rows[0];
    const idx = Object.fromEntries(COLUMNS.map((c) => [c.key, header.indexOf(c.header)]));
    const out = new Map();
    for (const r of rows.slice(1)) {
      const ref = r[idx.ref];
      if (!ref) continue;
      const row = { ref };
      for (const k of EDITABLE) if (idx[k] >= 0) row[k] = r[idx[k]] ?? "";
      out.set(ref, row);
    }
    return out;
  }

  return {
    kind: "sheet",
    async load() {
      const rows = await getValues(`${TABS.state}!A1:B`);
      const items = new Map(), files = new Map();
      let meta = {};
      for (const [key, json] of rows) {
        if (!key || !json) continue;
        const v = JSON.parse(json);
        if (key === "meta") meta = v;
        else if (key.startsWith("file:")) files.set(key.slice(5), v);
        else items.set(key, v);
      }
      return { items, files, meta };
    },

    async readEdits() {
      editsAtStart = await readEditsNow();
      return editsAtStart;
    },

    async save({ items, files, meta, links, checkup }) {
      // Someone may have typed in the sheet while this run was working: keep their newer values.
      const latest = await readEditsNow();
      const state = [["key", "json"], ["meta", JSON.stringify(meta)]];
      for (const [id, f] of files) state.push([`file:${id}`, JSON.stringify(f)]);
      for (const [id, it] of items) state.push([id, JSON.stringify(it)]);
      await putValues(TABS.state, state);

      const rows = sortRows([...items.values()].map((i) => itemToRow(i, links)));
      const values = [COLUMNS.map((c) => c.header)];
      for (const r of rows) {
        const start = editsAtStart.get(r.ref), now = latest.get(r.ref);
        const item = items.get(r.ref);
        values.push(COLUMNS.map((c) => {
          // Typed while this run was working: keep it; the next run will pick it up.
          if (c.editable && now && start && String(now[c.key] ?? "") !== String(start[c.key] ?? "")) return safeCell(now[c.key]);
          if (c.key === "decision" && item?.clearDecisionInSheet) return "";
          if (c.key === "cover") return r.cover ? `=IMAGE("${formulaText(r.cover)}")` : "";
          if (c.key === "source") return r.sourceLink ? `=HYPERLINK("${formulaText(r.sourceLink)}","${formulaText(r.source)}")` : safeCell(r.source);
          if (c.key === "link") return r.link ? `=HYPERLINK("${formulaText(r.link)}","${r.status === "Published" ? "Live page" : "Preview"}")` : "";
          return safeCell(r[c.key]);
        }));
      }
      await putValues(TABS.books, values);
      await putValues(TABS.uploads, [["File", "Uploaded", "Status", "Books found", "Note"], ...[...files.values()].filter((f) => f.mode !== "reconcile").map(fileToRow).map((r) => [safeCell(r.file), r.uploaded, r.status, r.found, safeCell(r.note)])]);
      if (checkup) {
        await putValues(TABS.checkup, [
          ["Catalog check-up"], [safeCell(checkup.summary)], [],
          ["Document", "Result", "Books"], ...checkup.documents.map((d) => [safeCell(d.name), d.status, d.books]),
          [], ["Missing or uncertain books are listed on the Books tab with “Missing from the site — add it?”."],
        ]);
      }
      for (const it of items.values()) delete it.clearDecisionInSheet;
    },

    /** One-time formatting: tabs, frozen header, column widths, dropdowns, colours, hidden state. */
    async setup() {
      const info = await call("GET", "?fields=sheets.properties");
      const existing = Object.fromEntries(info.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
      const add = Object.values(TABS).filter((t) => existing[t] === undefined).map((title) => ({ addSheet: { properties: { title, hidden: title === TABS.state } } }));
      if (add.length) {
        const r = await call("POST", ":batchUpdate", { requests: add });
        for (const rep of r.replies) existing[rep.addSheet.properties.title] = rep.addSheet.properties.sheetId;
      }
      const books = existing[TABS.books];
      const col = (k) => COLUMNS.findIndex((c) => c.key === k);
      const range = (k) => ({ sheetId: books, startRowIndex: 1, startColumnIndex: col(k), endColumnIndex: col(k) + 1 });
      const requests = [
        { updateSheetProperties: { properties: { sheetId: books, index: 0, gridProperties: { frozenRowCount: 1, frozenColumnCount: 2 } }, fields: "index,gridProperties.frozenRowCount,gridProperties.frozenColumnCount" } },
        { updateSheetProperties: { properties: { sheetId: existing[TABS.state], hidden: true }, fields: "hidden" } },
        ...COLUMNS.map((c, i) => ({ updateDimensionProperties: { range: { sheetId: books, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 }, properties: { pixelSize: c.width }, fields: "pixelSize" } })),
        { updateDimensionProperties: { range: { sheetId: books, dimension: "ROWS", startIndex: 1, endIndex: 1000 }, properties: { pixelSize: 80 }, fields: "pixelSize" } },
        { repeatCell: { range: { sheetId: books, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.95, green: 0.9, blue: 0.8 } } }, fields: "userEnteredFormat(textFormat,backgroundColor)" } },
        { repeatCell: { range: { sheetId: books, startRowIndex: 1 }, cell: { userEnteredFormat: { wrapStrategy: "WRAP", verticalAlignment: "TOP" } }, fields: "userEnteredFormat(wrapStrategy,verticalAlignment)" } },
        ...EDITABLE.map((k) => ({ repeatCell: { range: { ...range(k), startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { backgroundColor: { red: 1, green: 0.85, blue: 0.4 }, textFormat: { bold: true } } }, fields: "userEnteredFormat(backgroundColor,textFormat)" } })),
        { setDataValidation: { range: range("decision"), rule: { condition: { type: "ONE_OF_LIST", values: DECISIONS.map((v) => ({ userEnteredValue: v })) }, strict: true, showCustomUi: true } } },
        { setDataValidation: { range: range("format"), rule: { condition: { type: "ONE_OF_LIST", values: ["Paperback", "Hardcover", "Board Book", "Mass Market Paperback"].map((v) => ({ userEnteredValue: v })) }, strict: false, showCustomUi: true } } },
        { setDataValidation: { range: range("category"), rule: { condition: { type: "ONE_OF_LIST", values: SITE_GENRES.map((v) => ({ userEnteredValue: v })) }, strict: false, showCustomUi: true, inputMessage: "Pick one, or type several separated by commas" } } },
        ...Object.entries(STATUS_COLORS).map(([status, color]) => ({ addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId: books, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 }], booleanRule: { condition: { type: "TEXT_EQ", values: [{ userEnteredValue: status }] }, format: { backgroundColor: color } } } } })),
        { addProtectedRange: { protectedRange: { range: { sheetId: books, startRowIndex: 0, endRowIndex: 1 }, description: "Column headers are used by the catalog agent", warningOnly: true } } },
      ];
      await call("POST", ":batchUpdate", { requests });
      await putValues(TABS.help, HELP.map((l) => [l]));
    },
  };
}

const HELP = [
  "How to add books to the website",
  "",
  "1. Upload your order confirmation, invoice, receipt, screenshot, PDF, or book list to the “New Uploads” folder in Google Drive. (From your phone: open the folder in the Drive app → + → Upload.)",
  "2. Once a day the system reads it and adds each book to the Books tab. You don't need to type the books in.",
  "3. On the Books tab, fill in anything orange-headed that's missing: Copies, Your price, Category, or Description. The “Needs from you” column says exactly what's missing.",
  "4. Set Decision to Approve when a row looks right (or Skip to leave it out). Nothing goes on the website until it's approved AND Noah publishes it.",
  "",
  "What the statuses mean",
  "Processing — we're reading the upload and looking up the book.",
  "Needs information — something's missing (usually your price, or how many arrived).",
  "Ready for review — everything's filled in; set Decision to Approve or Skip.",
  "Approved — it's in the preview, waiting for Noah to publish.",
  "Published — it's live on the website (we checked).",
  "Couldn't process — we couldn't read it. See the Uploads tab or the note.",
  "Skipped / No change needed — nothing will happen for this row.",
  "",
  "Good to know",
  "• Uploading the same order twice (or a screenshot plus the PDF) is fine — books are only counted once.",
  "• If you change a price or description after approving, the row goes back to “Ready for review” so you can approve the new version.",
  "• Prices on supplier invoices are what you paid, so we never use them as your selling price.",
  "• Sort or filter this tab however you like. Please don't rename the column headers.",
];
