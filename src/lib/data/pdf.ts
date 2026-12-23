import "server-only";

import { asAuthors, shortCitation, yearOf } from "@/lib/format";
import type { PageHeading } from "@/lib/pdf/text";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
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
};

/** Everything the full-screen PDF viewer needs, or null if the paper doesn't exist (or isn't yours). */
export async function getViewerData(paperId: string): Promise<ViewerData | null> {
  if (!isUuid(paperId)) return null;
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("papers")
    .select(`id, title, authors, published_on, ${PDF_COLUMNS}, notes ( id ), highlights ( ${HIGHLIGHT_COLUMNS} )`)
    .eq("id", paperId)
    .maybeSingle();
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
  };
}
