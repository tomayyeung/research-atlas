"use client";

/**
 * Lazy loader for PDF.js in the browser. The library (~1 MB) and its viewer components load only
 * when a PDF is shown. The worker and data files are served from /pdfjs (copied from node_modules
 * by scripts/copy-pdfjs-assets.mjs, so they always match the installed version).
 */

type PdfjsLib = typeof import("pdfjs-dist");
type PdfjsViewer = typeof import("pdfjs-dist/web/pdf_viewer.mjs");

export type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
export type PdfLoadingTask = import("pdfjs-dist").PDFDocumentLoadingTask;
export type PdfViewerInstance = import("pdfjs-dist/web/pdf_viewer.mjs").PDFViewer;
export type PdfEventBus = import("pdfjs-dist/web/pdf_viewer.mjs").EventBus;
export type PdfFindController = import("pdfjs-dist/web/pdf_viewer.mjs").PDFFindController;

const ASSETS = "/pdfjs";

let loading: Promise<{ lib: PdfjsLib; viewer: PdfjsViewer }> | null = null;

export function loadPdfjs() {
  loading ??= (async () => {
    const lib = await import("pdfjs-dist");
    lib.GlobalWorkerOptions.workerSrc = `${ASSETS}/pdf.worker.min.mjs`;
    // pdf_viewer.mjs reads the library from this global when it is first imported.
    (globalThis as unknown as { pdfjsLib: PdfjsLib }).pdfjsLib = lib;
    const viewer = await import("pdfjs-dist/web/pdf_viewer.mjs");
    return { lib, viewer };
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** Start loading a PDF from a (signed) URL. */
export async function openPdf(url: string): Promise<PdfLoadingTask> {
  const { lib } = await loadPdfjs();
  return lib.getDocument({
    url,
    cMapUrl: `${ASSETS}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}/standard_fonts/`,
    wasmUrl: `${ASSETS}/wasm/`,
    iccUrl: `${ASSETS}/iccs/`,
    verbosity: 0,
  });
}

/** A user-facing message for a PDF that failed to load. */
export function pdfErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "PasswordException") return "This PDF is password-protected.";
  if (name === "InvalidPDFException") return "This PDF couldn't be read. It may be damaged.";
  if (name === "ResponseException" || name === "UnexpectedResponseException") {
    return "The PDF couldn't be downloaded. The link may have expired; reload the page.";
  }
  return "The PDF couldn't be shown. Reload the page to try again.";
}
