/**
 * PDF text extraction with PDF.js (Node). Server code imports it through ./extract (server-only);
 * the seed script imports this file directly.
 *
 * PDF.js parses on the calling thread in Node (no real worker), so a heavy or hostile file could
 * stall or exhaust the server. Parsing therefore runs in a worker thread with its own memory limit
 * and a hard timeout; only the small line lists come back to this thread.
 */
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { MAX_PDF_BYTES } from "./rects";
import { findHeadings, joinLines, type PageHeading, type PageLine } from "./text";

/** A PDF that can't be used, with a message for the user. */
export class PdfValidationError extends Error {}

export type ExtractedPage = { page: number; text: string; headings: PageHeading[] };

export type ExtractedPdf = {
  /** Null when the server couldn't finish opening the file (the browser may still show it). */
  pageCount: number | null;
  pages: ExtractedPage[];
  /** ready: text found; empty: no selectable text (likely a scan); failed: couldn't extract. */
  textStatus: "ready" | "empty" | "failed";
};

/** Stop extracting text after this long; pages done so far are kept. */
const EXTRACT_BUDGET_MS = 45_000;
/** Terminate the worker outright after this long (a single page can hang). */
const HARD_TIMEOUT_MS = 60_000;
/** Heap limit for the parsing worker. */
const WORKER_HEAP_MB = 768;

/** Quick checks before parsing: size and the %PDF- signature near the start. */
export function checkPdfBytes(bytes: Uint8Array) {
  if (bytes.byteLength === 0) throw new PdfValidationError("The file is empty.");
  if (bytes.byteLength > MAX_PDF_BYTES) throw new PdfValidationError("PDFs are limited to 50 MB.");
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (!head.includes("%PDF-")) throw new PdfValidationError("This file isn't a PDF.");
}

/** Runs in the worker thread (plain CommonJS, evaluated from this string). Posts one message per page. */
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
(async () => {
  let task;
  try {
    const pdfjs = await import(workerData.pdfjsUrl);
    task = pdfjs.getDocument({
      data: workerData.bytes,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
      verbosity: 0,
    });
    let doc;
    try {
      doc = await task.promise;
    } catch (err) {
      parentPort.postMessage({ type: "invalid", name: (err && err.name) || "" });
      return;
    }
    parentPort.postMessage({ type: "count", pageCount: doc.numPages });
    const started = Date.now();
    for (let n = 1; n <= doc.numPages; n++) {
      if (Date.now() - started > workerData.budgetMs) break;
      try {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const lines = [];
        let current = null;
        for (const item of content.items) {
          if (!("str" in item)) continue;
          if (!current && item.str.trim()) {
            const t = pdfjs.Util.transform(viewport.transform, item.transform);
            const fontHeight = Math.hypot(item.transform[2], item.transform[3]);
            current = { text: "", x: t[4] / viewport.width, y: (t[5] - fontHeight) / viewport.height };
          }
          if (current) current.text += item.str;
          if (item.hasEOL && current) {
            lines.push(current);
            current = null;
          }
        }
        if (current) lines.push(current);
        page.cleanup();
        parentPort.postMessage({ type: "page", page: n, lines });
      } catch (err) {
        parentPort.postMessage({ type: "page", page: n, lines: [] });
      }
    }
    parentPort.postMessage({ type: "done" });
  } catch (err) {
    parentPort.postMessage({ type: "crash", message: String((err && err.message) || err) });
  } finally {
    if (task) await task.destroy().catch(() => {});
  }
})();
`;

type WorkerMessage =
  | { type: "invalid"; name: string }
  | { type: "count"; pageCount: number }
  | { type: "page"; page: number; lines: PageLine[] }
  | { type: "done" }
  | { type: "crash"; message: string };

let pdfjsUrl: string | null = null;
function resolvePdfjs() {
  pdfjsUrl ??= pathToFileURL(
    createRequire(join(process.cwd(), "package.json")).resolve("pdfjs-dist/legacy/build/pdf.mjs"),
  ).href;
  return pdfjsUrl;
}

/**
 * Parse a PDF with PDF.js and extract each page's text and section headings. Throws
 * PdfValidationError for files PDF.js can't open (corrupt, password-protected). If the worker runs
 * out of time or memory, the pages done so far are returned with textStatus "failed" (or "ready" if
 * some text was found).
 */
export async function extractPdf(bytes: Uint8Array): Promise<ExtractedPdf> {
  checkPdfBytes(bytes);
  // Transferred to the worker; the caller keeps its own bytes (they're uploaded afterwards).
  const copy = bytes.slice();

  return new Promise<ExtractedPdf>((resolve, reject) => {
    const pages: ExtractedPage[] = [];
    let pageCount: number | null = null;
    let chars = 0;
    let settled = false;

    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { bytes: copy, pdfjsUrl: resolvePdfjs(), budgetMs: EXTRACT_BUDGET_MS },
      transferList: [copy.buffer as ArrayBuffer],
      resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
      stdout: true,
      stderr: true,
    });

    const finish = (outcome: { error?: PdfValidationError; incomplete?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      if (outcome.error) {
        reject(outcome.error);
        return;
      }
      if (outcome.incomplete) console.warn(`extractPdf: ${outcome.incomplete} after ${pages.length} pages`);
      const textStatus = chars >= 40 ? "ready" : outcome.incomplete ? "failed" : "empty";
      resolve({ pageCount, pages, textStatus });
    };

    const timer = setTimeout(() => finish({ incomplete: "timed out" }), HARD_TIMEOUT_MS);

    worker.on("message", (message: WorkerMessage) => {
      switch (message.type) {
        case "invalid":
          finish({
            error: new PdfValidationError(
              message.name === "PasswordException"
                ? "This PDF is password-protected. Remove the password and upload it again."
                : "This PDF couldn't be read. It may be damaged.",
            ),
          });
          break;
        case "count":
          pageCount = message.pageCount;
          break;
        case "page": {
          const text = joinLines(message.lines.map((l) => l.text));
          chars += text.replace(/\s/g, "").length;
          pages.push({ page: message.page, text, headings: findHeadings(message.lines) });
          break;
        }
        case "done":
          finish({ incomplete: pages.length < (pageCount ?? 0) ? "stopped (time budget)" : undefined });
          break;
        case "crash":
          finish({ incomplete: `crashed (${message.message})` });
          break;
      }
    });
    worker.on("error", (err) => finish({ incomplete: `failed (${err.message})` }));
    worker.on("exit", (code) => finish({ incomplete: `exited (${code})` }));
  });
}
