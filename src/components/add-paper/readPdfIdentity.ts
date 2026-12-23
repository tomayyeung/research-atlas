"use client";

import { openPdf, type PdfLoadingTask } from "@/components/pdf/pdfjs";
import { IDENTIFY_PAGES, identifyPdf, textFromItems, type PdfIdentity } from "@/lib/pdf/identify-pdf";

/** Give up quietly after this long: the dialog never waits on it. */
const BUDGET_MS = 15_000;

export type PdfIdentityRead = {
  /** The identity, or null if the PDF couldn't be read (password, damage, timeout, cancelled). */
  promise: Promise<PdfIdentity | null>;
  cancel: () => void;
};

/**
 * Read a chosen PDF in the browser (PDF.js in its worker, so the page stays responsive): its
 * document info, XMP metadata and the text of its first pages, and work out which paper it is. Never
 * throws; a PDF that can't be read resolves to null.
 */
export function readPdfIdentity(file: File): PdfIdentityRead {
  const url = URL.createObjectURL(file);
  let task: PdfLoadingTask | null = null;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settle: (value: PdfIdentity | null) => void = () => {};

  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    URL.revokeObjectURL(url);
    void task?.destroy().catch(() => {});
    settle(null);
  };

  const promise = new Promise<PdfIdentity | null>((resolve) => {
    settle = resolve;
    timer = setTimeout(finish, BUDGET_MS);
    void (async () => {
      try {
        const loading = await openPdf(url);
        task = loading;
        if (done) {
          void loading.destroy().catch(() => {});
          return;
        }
        const doc = await loading.promise;
        const meta = await doc.getMetadata().catch(() => null);
        const pages: string[] = [];
        for (let n = 1; n <= Math.min(IDENTIFY_PAGES, doc.numPages) && !done; n++) {
          try {
            const page = await doc.getPage(n);
            pages.push(textFromItems((await page.getTextContent()).items));
            page.cleanup();
          } catch {
            pages.push("");
          }
        }
        if (done) return;
        const xmp = meta?.metadata?.getRaw();
        resolve(
          identifyPdf({ info: meta?.info, xmp: typeof xmp === "string" ? xmp : null, pages, filename: file.name }),
        );
      } catch {
        // Password-protected, damaged or not a PDF: say nothing, the upload reports real problems.
      } finally {
        finish();
      }
    })();
  });

  return { promise, cancel: finish };
}
