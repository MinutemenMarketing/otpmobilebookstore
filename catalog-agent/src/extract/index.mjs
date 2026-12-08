// Routes one uploaded file to the right extractor. Deterministic parsing first; AI only for
// images, PDFs, and unstructured text. Returns { document, lines } or throws ExtractError.
import { extractText, getDocumentProxy } from "unpdf";
import readXlsx from "read-excel-file/node";
import { finalizeLine } from "./lines.mjs";
import { linesFromRows, linesFromTextList, looksLikeSimpleList, parseCsv } from "./tabular.mjs";
import { findIsbnsInText } from "../isbn.mjs";
import { AiSoftError } from "../ai.mjs";

/** permanent=true: retrying won't help (unreadable, unsupported). false: try again next run. */
export class ExtractError extends Error {
  constructor(message, { permanent = true, userMessage } = {}) {
    super(message);
    this.permanent = permanent;
    this.userMessage = userMessage || message;
  }
}

const IMAGE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

export function detectKind(name, mimeType) {
  const ext = (String(name).toLowerCase().match(/\.[a-z0-9]+$/) || [""])[0];
  if (mimeType === "application/pdf" || ext === ".pdf") return { kind: "pdf" };
  if (IMAGE_TYPES[ext] || /^image\/(png|jpeg|webp|gif)$/.test(mimeType || "")) return { kind: "image", mediaType: IMAGE_TYPES[ext] || mimeType };
  if (/^image\/(heic|heif)$/.test(mimeType || "") || ext === ".heic" || ext === ".heif") return { kind: "heic" };
  if (ext === ".csv" || ext === ".tsv" || mimeType === "text/csv" || mimeType === "text/tab-separated-values") return { kind: "csv" };
  if (ext === ".xlsx" || mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return { kind: "xlsx" };
  if (ext === ".txt" || ext === ".md" || (mimeType || "").startsWith("text/")) return { kind: "text" };
  return { kind: "unsupported" };
}

function emptyDocument(type = "unknown") {
  return { readable: true, documentType: type, supplier: null, orderNumber: null, orderDate: null, notes: null };
}

function fromAi(result, { textIsbns } = {}) {
  const doc = result.document || emptyDocument();
  if (!doc.readable) return { document: doc, lines: [] };
  const lines = (result.lines || []).map((l) => {
    const line = finalizeLine(l, { page: l.page ?? null, label: l.rowHint || null });
    // Anti-misread check: if the PDF has a text layer, an ISBN the AI reported must appear in it.
    if (textIsbns && textIsbns.size && line.isbn13 && !textIsbns.has(line.isbn13)) line.problems.push("isbn-not-in-document-text");
    if (line.confidence < 0.7) line.problems.push("low-confidence-reading");
    return line;
  });
  return { document: doc, lines };
}

async function aiOrFail(ai, fn) {
  if (!ai) throw new ExtractError("AI reader not configured", { permanent: false, userMessage: "Waiting for setup — this file needs the document reader, which isn't connected yet." });
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AiSoftError) throw new ExtractError(err.message, { permanent: true, userMessage: "We couldn't read this file. Try a clearer screenshot or the original PDF." });
    throw new ExtractError(err.message || "AI request failed", { permanent: false, userMessage: "Temporary problem reading this file — it will be retried automatically." });
  }
}

export async function extractFile({ name, mimeType, data }, { ai }) {
  const { kind, mediaType } = detectKind(name, mimeType);
  if (!data || data.length === 0) throw new ExtractError("empty file", { userMessage: "This file is empty." });

  switch (kind) {
    case "csv": {
      const { lines, problems } = linesFromRows(parseCsv(data.toString("utf8")));
      if (problems.length) throw new ExtractError("no recognizable columns", { userMessage: "We couldn't find ISBN or Title columns in this spreadsheet." });
      return { document: emptyDocument("inventory-list"), lines };
    }
    case "xlsx": {
      let rows;
      try {
        rows = (await readXlsx(data)).map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c)));
      } catch {
        throw new ExtractError("xlsx unreadable", { userMessage: "This spreadsheet couldn't be opened. Try exporting it as CSV." });
      }
      const { lines, problems } = linesFromRows(rows.map((r) => r.map((c) => (c === null ? "" : typeof c === "number" && c > 1e9 ? String(c) : c))));
      if (problems.length) throw new ExtractError("no recognizable columns", { userMessage: "We couldn't find ISBN or Title columns in this spreadsheet." });
      return { document: emptyDocument("inventory-list"), lines };
    }
    case "text": {
      const text = data.toString("utf8");
      if (looksLikeSimpleList(text)) return { document: emptyDocument("book-list"), lines: linesFromTextList(text).lines };
      const res = await aiOrFail(ai, () => ai.extractLines({ kind: "text", text: text.slice(0, 200_000) }));
      return fromAi(res, { textIsbns: findIsbnsInText(text) });
    }
    case "pdf": {
      let text = "", pages = 0;
      try {
        const pdf = await getDocumentProxy(new Uint8Array(data));
        const out = await extractText(pdf, { mergePages: true });
        text = out.text || "";
        pages = out.totalPages || 0;
      } catch {
        throw new ExtractError("pdf unreadable", { userMessage: "This PDF couldn't be opened (it may be damaged or password-protected)." });
      }
      if (pages > 90) throw new ExtractError("pdf too long", { userMessage: "This PDF is very long. Please upload just the order pages." });
      // Claude reads the PDF pages directly (handles scans and tables); the text layer, when
      // present, is used to double-check every ISBN it reports.
      const res = await aiOrFail(ai, () => ai.extractLines({ kind: "pdf", data }));
      return fromAi(res, { textIsbns: text.trim().length > 100 ? findIsbnsInText(text) : null });
    }
    case "image": {
      if (data.length > 4.5 * 1024 * 1024) throw new ExtractError("image too large", { userMessage: "This image is too large. Try a regular screenshot instead of a full-resolution photo." });
      const res = await aiOrFail(ai, () => ai.extractLines({ kind: "image", data, mediaType }));
      return fromAi(res);
    }
    case "heic":
      throw new ExtractError("heic", { userMessage: "iPhone HEIC photos aren't supported yet — please upload a screenshot (PNG/JPG) instead." });
    default:
      throw new ExtractError("unsupported type", { userMessage: "This file type isn't supported. Upload a PDF, screenshot, photo, CSV, Excel file, or text list." });
  }
}
