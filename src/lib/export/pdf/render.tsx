import { renderToBuffer } from "@react-pdf/renderer";
import type { ExportInput } from "../types";
import { NotesPdf } from "./document";
import { pdfCoverage, pdfSafeInput, registerPdfFonts } from "./fonts";

/** Render the notes to PDF bytes (server only: react-pdf's Node build). */
export async function renderPdf(input: ExportInput): Promise<Uint8Array<ArrayBuffer>> {
  registerPdfFonts();
  const safe = pdfSafeInput(input, await pdfCoverage());
  return new Uint8Array(await renderToBuffer(<NotesPdf input={safe} />));
}
