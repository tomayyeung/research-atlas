import type { NotesDoc } from "@/lib/notes/schema";
import type { Exporter } from "../types";

/**
 * Longest notes (printed characters) a PDF is made for. react-pdf lays pages out on the server's
 * main thread and its pagination grows faster than linearly (~6 s at this size), so one request
 * can't hold the server up for minutes. Markdown export has no such limit.
 */
export const MAX_PDF_CHARS = 200_000;

const NOT_PRINTED = new Set(["type", "id", "href", "figureId", "highlightId", "figureIds", "auto", "width"]);

/** Characters of text a document prints (text, captions, titles, footnotes …). */
export function printedChars(doc: NotesDoc): number {
  let total = 0;
  const walk = (value: unknown, key?: string) => {
    if (typeof value === "string") {
      if (!key || !NOT_PRINTED.has(key)) total += value.length;
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === "object") {
      for (const [k, item] of Object.entries(value)) walk(item, k);
    }
  };
  walk(doc.content);
  return total;
}

export function pdfTooLong(doc: NotesDoc): string | null {
  const chars = printedChars(doc);
  if (chars <= MAX_PDF_CHARS) return null;
  const n = (value: number) => value.toLocaleString("en-GB");
  return `These notes are too long to export as PDF (${n(chars)} characters; the limit is ${n(MAX_PDF_CHARS)}). Export them as Markdown instead.`;
}

export const pdfExporter: Exporter = {
  format: "pdf",
  label: "PDF",
  extension: "pdf",
  contentType: "application/pdf",
  needsImages: true,
  refuse: (input) => pdfTooLong(input.doc),
  // Loaded on demand so other formats (and the registry) don't pull in react-pdf and the fonts.
  render: async (input) => (await import("./render")).renderPdf(input),
};
