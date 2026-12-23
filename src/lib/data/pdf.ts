import "server-only";

import type { CaptureRect, FigureType } from "@/lib/figures/model";
import { asAuthors, shortCitation, yearOf } from "@/lib/format";
import type { PageHeading } from "@/lib/pdf/text";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { listCapturedRegions, listFigureTypes, parseCaptureRect, type CapturedRegion } from "./figures";
import { HIGHLIGHT_COLUMNS, PDF_COLUMNS, sortHighlights, toPdfInfo, type HighlightInfo, type PdfInfo } from "./papers";

export const PDFS_BUCKET = "pdfs";

/**
 * PDFs are owner-only and reached through short-lived signed URLs (brief §8). An hour covers a
 * reading session; PDF.js fetches the whole file soon after opening it.
 */
const PDF_URL_TTL_SECONDS = 60 * 60;

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** File name for downloads: the uploaded name, else "Lee et al. 2023 - Title.pdf". */
export function pdfDownloadName(filename: string | null, citation: string, title: string) {
  if (filename && /\.pdf$/i.test(filename)) return filename;
  const base = `${citation} - ${title}`
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${base || "paper"}.pdf`;
}

export async function signPdf(supabase: ServerSupabase, path: string, download?: string) {
  const { data, error } = await supabase.storage
    .from(PDFS_BUCKET)
    .createSignedUrl(path, PDF_URL_TTL_SECONDS, download ? { download } : undefined);
  if (error || !data?.signedUrl) throw new Error(`Could not open the PDF: ${error?.message ?? "no URL"}`);
  return data.signedUrl;
}

export type ViewerData = {
  paper: {
    id: string;
    title: string;
    /** "Lee et al. 2023" */
    citation: string;
    hasNotes: boolean;
  };
  /** Null when the paper has no PDF. */
  pdf: (PdfInfo & { url: string; downloadUrl: string }) | null;
  highlights: HighlightInfo[];
  /** Section headings per page, for labeling new highlights. */
  headings: Record<number, PageHeading[]>;
  /** Figures captured from this PDF (outlined in Capture figure mode). */
  capturedRegions: CapturedRegion[];
  /** The user's figure types, for Capture figure's form. */
  figureTypes: FigureType[];
  /**
   * The figure the viewer was opened to show (`?figure=`, "Show in PDF"): its page in this PDF and
   * captured region, when it has them. Null when not asked for, not found or not this paper's.
   */
  figure: { id: string; page: number | null; rect: CaptureRect | null } | null;
};

/** The figure "Show in PDF" asked for, if it belongs to this paper. */
async function focusFigure(supabase: ServerSupabase, paperId: string, figureId: string): Promise<ViewerData["figure"]> {
  const { data, error } = await supabase
    .from("figures")
    .select("id, source, source_page, capture_rect")
    .eq("id", figureId)
    .eq("paper_id", paperId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the figure: ${error.message}`);
  if (!data) return null;
  // A supplement figure's page is in another file.
  const main = data.source === "main";
  return {
    id: data.id,
    page: main ? data.source_page : null,
    rect: main && data.source_page ? parseCaptureRect(data.capture_rect) : null,
  };
}

/**
 * Everything the full-screen PDF viewer needs, or null if the paper doesn't exist (or isn't yours).
 * `figureId`: a figure to show (`?figure=`).
 */
export async function getViewerData(
  paperId: string,
  options: { figureId?: string | null } = {},
): Promise<ViewerData | null> {
  if (!isUuid(paperId)) return null;
  const supabase = await createClient();
  const figureId = options.figureId && isUuid(options.figureId) ? options.figureId : null;
  const [{ data: row, error }, capturedRegions, figureTypes, figure] = await Promise.all([
    supabase
      .from("papers")
      .select(`id, title, authors, published_on, ${PDF_COLUMNS}, notes ( id ), highlights ( ${HIGHLIGHT_COLUMNS} )`)
      .eq("id", paperId)
      .maybeSingle(),
    listCapturedRegions(supabase, paperId),
    listFigureTypes(supabase),
    figureId ? focusFigure(supabase, paperId, figureId) : null,
  ]);
  if (error) throw new Error(`Could not load this paper: ${error.message}`);
  if (!row) return null;

  const citation = shortCitation(asAuthors(row.authors), yearOf(row.published_on));
  const info = toPdfInfo(row);
  let pdf: ViewerData["pdf"] = null;
  const headings: Record<number, PageHeading[]> = {};

  if (info && row.pdf_path) {
    const [url, downloadUrl, pages] = await Promise.all([
      signPdf(supabase, row.pdf_path),
      signPdf(supabase, row.pdf_path, pdfDownloadName(info.filename, citation, row.title)),
      supabase.from("paper_pages").select("page, headings").eq("paper_id", paperId).neq("headings", "[]"),
    ]);
    pdf = { ...info, url, downloadUrl };
    for (const p of pages.data ?? []) {
      if (Array.isArray(p.headings) && p.headings.length) headings[p.page] = p.headings as PageHeading[];
    }
  }

  const notes = row.notes;
  return {
    paper: {
      id: row.id,
      title: row.title,
      citation,
      hasNotes: Array.isArray(notes) ? notes.length > 0 : Boolean(notes),
    },
    pdf,
    highlights: sortHighlights(row.highlights),
    headings,
    capturedRegions,
    figureTypes,
    figure,
  };
}
