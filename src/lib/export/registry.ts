import { markdownExporter } from "./markdown";
import { pdfExporter } from "./pdf";
import type { Exporter } from "./types";

/** Every download format, in menu order. A DOCX exporter slots in here. */
export const EXPORTERS: readonly Exporter[] = [markdownExporter, pdfExporter];

export function getExporter(format: string): Exporter | null {
  const wanted = format.toLowerCase();
  return EXPORTERS.find((e) => e.format === wanted) ?? null;
}
