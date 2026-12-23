"use client";

import {
  attachOpenAccessPdf,
  attachUploadedPdf,
  createPdfUpload,
  type OpenAccessAttachResult,
  type PdfAttached,
} from "@/app/actions/pdf";
import type { ActionResult } from "@/app/actions/shared";
import { MAX_PDF_BYTES } from "@/lib/pdf/rects";

export const PDF_ACCEPT = "application/pdf,.pdf";

export type UploadProgress =
  | { phase: "uploading"; fraction: number }
  /** Uploaded; the server is checking the file and extracting its text. */
  | { phase: "processing" };

/** A message if the file can't be a PDF we accept, else null (the server checks again). */
export function checkPdfFile(file: File): string | null {
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_PDF_BYTES) return "PDFs are limited to 50 MB.";
  const looksPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  return looksPdf ? null : "Choose a PDF file.";
}

/** PUT the file to a signed Storage upload URL, reporting progress. */
function put(url: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", "application/pdf");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(xhr.status === 413 ? "PDFs are limited to 50 MB." : `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("The upload was cancelled."));
    xhr.send(file);
  });
}

/** Toast text after attaching a PDF: page count and whether its text is usable. */
export function attachSummary(result: PdfAttached, ready = ""): string {
  const pages = result.pageCount ? `${result.pageCount} pages.` : "Attached.";
  if (result.textStatus === "empty")
    return `${pages} It has no selectable text, so highlighting and search aren’t available.`;
  if (result.textStatus === "failed")
    return `${pages} Its text couldn’t be read, so searching its text isn’t available.`;
  return ready ? `${pages} ${ready}` : pages;
}

const NETWORK_ERROR = "The connection to the server was lost. Check your connection and try again.";

/**
 * Upload a PDF for a paper and attach it (replacing any previous PDF): signed upload straight to
 * Storage, then the server validates it and extracts the page text. Never rejects: network and
 * server failures come back as `{ ok: false, error }`.
 */
export async function uploadPdf(
  paperId: string,
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<ActionResult<PdfAttached>> {
  const invalid = checkPdfFile(file);
  if (invalid) return { ok: false, error: invalid };

  try {
    const start = await createPdfUpload(paperId, file.size);
    if (!start.ok) return start;

    try {
      onProgress?.({ phase: "uploading", fraction: 0 });
      await put(start.signedUrl, file, (fraction) => onProgress?.({ phase: "uploading", fraction }));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "The upload failed. Try again." };
    }

    onProgress?.({ phase: "processing" });
    return await attachUploadedPdf(paperId, start.path, file.name);
  } catch (err) {
    console.error("uploadPdf", err);
    return { ok: false, error: NETWORK_ERROR };
  }
}

/** attachOpenAccessPdf that never rejects (a dropped connection becomes `{ ok: false }`). */
export async function attachOpenAccess(paperId: string): Promise<OpenAccessAttachResult> {
  try {
    return await attachOpenAccessPdf(paperId);
  } catch (err) {
    console.error("attachOpenAccess", err);
    return { ok: false, error: NETWORK_ERROR };
  }
}
