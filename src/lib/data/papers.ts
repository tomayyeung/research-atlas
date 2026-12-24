import "server-only";

import { sortTags, type PaperStatus, type Tag } from "@/lib/domain";
import { figureHeading } from "@/lib/figures/model";
import { asAuthors, yearOf, type Author, type DatePrecision } from "@/lib/format";
import { asNotesDoc, type NotesDoc, type SectionSummary } from "@/lib/notes/schema";
import { parseRects, type HighlightRect } from "@/lib/pdf/rects";
import { createClient } from "@/lib/supabase/server";
import { signFigurePaths } from "./storage";
import { TAG_SELECT, toTag } from "./tags";

/**
 * Server-side data access for papers. Every query runs with the signed-in user's session, so
 * RLS restricts results to their own rows; callers never pass an owner id.
 */

export type CoverInfo = {
  figureId: string;
  url: string | null;
  label: string | null;
  title: string;
  caption: string;
  figureType: string | null;
};

/** A figure linked to a finding, as the Library's detail panel lists it. */
export type FindingFigure = {
  id: string;
  /** Its label ("Fig 2B"), else its heading (title or the start of its caption). */
  name: string;
  title: string;
};

export type FindingSummary = {
  id: string;
  label: string;
  summary: string;
  figures: FindingFigure[];
};

export type LibraryPaper = {
  id: string;
  title: string;
  authors: Author[];
  journal: string | null;
  year: number | null;
  doi: string | null;
  /** The rest of the details, for Edit details in the panel. */
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null;
  publishedPrecision: DatePrecision;
  pmid: string | null;
  arxivId: string | null;
  sourceUrl: string | null;
  /** For the delete confirmation. */
  hasPdf: boolean;
  highlightCount: number;
  status: PaperStatus;
  starred: boolean;
  recommended: boolean;
  myResearch: boolean;
  modifiedAt: string;
  createdAt: string;
  cover: CoverInfo | null;
  figureCount: number;
  findings: FindingSummary[];
  sections: SectionSummary[] | null; // null when the paper has no notes yet
  tags: Tag[];
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Stored section summaries. Entries still marked `auto` are old Paper details / Tags sections (see dropAutoSections). */
function asSections(value: unknown): SectionSummary[] {
  if (!Array.isArray(value)) return [];
  return (value as (SectionSummary & { auto?: unknown })[]).filter((s) => !s.auto);
}

const LIBRARY_SELECT = `
  id, title, authors, journal, published_on, doi, status, starred, recommended, my_research,
  modified_at, created_at, volume, issue, pages, published_precision, pmid, arxiv_id, source_url, pdf_path,
  highlights ( count ),
  cover:figures!papers_cover_figure_fkey ( id, image_path, label, title, caption, figure_type:figure_types ( name ) ),
  figures!figures_paper_id_owner_id_fkey ( count ),
  findings ( id, label, summary, position, figures!figures_finding_id_owner_id_fkey ( id, label, title, caption, created_at ) ),
  notes ( sections_filled ),
  paper_tags ( ${TAG_SELECT} )
` as const;

type FindingRow = {
  id: string;
  label: string;
  summary: string;
  position: number;
  figures: { id: string; label: string | null; title: string; caption: string; created_at: string }[];
};

/**
 * A paper's findings in document order (F1…Fn), each with its linked figures: labelled ones first
 * in label order ("Fig 2" before "Fig 10"), then the rest oldest first.
 */
export function findingSummaries(rows: FindingRow[]): FindingSummary[] {
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((f) => ({
      id: f.id,
      label: f.label,
      summary: f.summary,
      figures: [...f.figures]
        .sort((a, b) => {
          const la = a.label?.trim() ?? "";
          const lb = b.label?.trim() ?? "";
          if (la && lb) return la.localeCompare(lb, undefined, { numeric: true, sensitivity: "base" });
          if (la || lb) return la ? -1 : 1;
          return a.created_at.localeCompare(b.created_at);
        })
        .map((fig) => ({
          id: fig.id,
          name: fig.label?.trim() || figureHeading(fig),
          title: fig.title.trim(),
        })),
    }));
}

/** All of the user's papers, newest modification first, with what the Library needs. */
export async function listLibraryPapers(): Promise<LibraryPaper[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("papers")
    .select(LIBRARY_SELECT)
    .order("modified_at", { ascending: false })
    .order("id");
  if (error) throw new Error(`Could not load your library: ${error.message}`);

  const rows = data ?? [];
  const urls = await signFigurePaths(
    supabase,
    rows.map((r) => one(r.cover)?.image_path),
  );

  return rows.map((r) => {
    const cover = one(r.cover);
    const notes = one(r.notes);
    return {
      id: r.id,
      title: r.title,
      authors: asAuthors(r.authors),
      journal: r.journal,
      year: yearOf(r.published_on),
      doi: r.doi,
      volume: r.volume,
      issue: r.issue,
      pages: r.pages,
      publishedOn: r.published_on,
      publishedPrecision: r.published_precision,
      pmid: r.pmid,
      arxivId: r.arxiv_id,
      sourceUrl: r.source_url,
      hasPdf: Boolean(r.pdf_path),
      highlightCount: r.highlights[0]?.count ?? 0,
      status: r.status,
      starred: r.starred,
      recommended: r.recommended,
      myResearch: r.my_research,
      modifiedAt: r.modified_at,
      createdAt: r.created_at,
      cover: cover
        ? {
            figureId: cover.id,
            url: urls.get(cover.image_path) ?? null,
            label: cover.label,
            title: cover.title,
            caption: cover.caption,
            figureType: one(cover.figure_type)?.name ?? null,
          }
        : null,
      figureCount: r.figures[0]?.count ?? 0,
      findings: findingSummaries(r.findings),
      sections: notes ? asSections(notes.sections_filled) : null,
      tags: sortTags(r.paper_tags.map((pt) => toTag(pt.tags)).filter((t): t is Tag => Boolean(t))),
    };
  });
}

/** Ranked ids of the user's papers matching a search query (titles, authors, notes, captions…). */
export async function searchPaperIds(query: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_papers", { q });
  if (error) throw new Error(`Search failed: ${error.message}`);
  return (data ?? []).map((row) => row.paper_id);
}

export type FigureInfo = {
  id: string;
  url: string | null;
  label: string | null;
  title: string;
  caption: string;
  figureType: string | null;
  sourcePage: number | null;
};

export type HighlightInfo = {
  id: string;
  page: number;
  quote: string;
  note: string;
  sectionLabel: string | null;
  /** Position on the page (normalized); empty until the viewer anchors it by its quote text. */
  rects: HighlightRect[];
  createdAt: string;
};

export const HIGHLIGHT_COLUMNS = "id, page, quote, note, section_label, rects, created_at" as const;

type HighlightRow = {
  id: string;
  page: number;
  quote: string;
  note: string;
  section_label: string | null;
  rects: unknown;
  created_at: string;
};

export function toHighlightInfo(h: HighlightRow): HighlightInfo {
  return {
    id: h.id,
    page: h.page,
    quote: h.quote,
    note: h.note,
    sectionLabel: h.section_label,
    rects: parseRects(h.rects),
    createdAt: h.created_at,
  };
}

/** By page, then oldest first. */
export function sortHighlights(rows: HighlightRow[]): HighlightInfo[] {
  return [...rows].sort((a, b) => a.page - b.page || a.created_at.localeCompare(b.created_at)).map(toHighlightInfo);
}

/** The paper's attached PDF (the file itself is only reachable through short-lived signed URLs). */
export type PdfInfo = {
  filename: string | null;
  pageCount: number | null;
  sizeBytes: number | null;
  /** ready: searchable text; empty: no selectable text (a scan); failed: extraction failed. */
  textStatus: "ready" | "empty" | "failed" | null;
  source: "upload" | "open_access" | null;
  addedAt: string | null;
};

type PdfRow = {
  pdf_path: string | null;
  pdf_filename: string | null;
  pdf_page_count: number | null;
  pdf_size_bytes: number | null;
  pdf_text_status: string | null;
  pdf_source: string | null;
  pdf_added_at: string | null;
};

export const PDF_COLUMNS =
  "pdf_path, pdf_filename, pdf_page_count, pdf_size_bytes, pdf_text_status, pdf_source, pdf_added_at" as const;

export function toPdfInfo(row: PdfRow): PdfInfo | null {
  if (!row.pdf_path) return null;
  return {
    filename: row.pdf_filename,
    pageCount: row.pdf_page_count,
    sizeBytes: row.pdf_size_bytes,
    textStatus: (["ready", "empty", "failed"] as const).find((s) => s === row.pdf_text_status) ?? null,
    source: (["upload", "open_access"] as const).find((s) => s === row.pdf_source) ?? null,
    addedAt: row.pdf_added_at,
  };
}

export type PaperDetail = {
  id: string;
  title: string;
  authors: Author[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null;
  publishedPrecision: DatePrecision;
  doi: string | null;
  pmid: string | null;
  arxivId: string | null;
  sourceUrl: string | null;
  status: PaperStatus;
  starred: boolean;
  recommended: boolean;
  myResearch: boolean;
  hasPdf: boolean;
  pdf: PdfInfo | null;
  modifiedAt: string;
  createdAt: string;
  cover: CoverInfo | null;
  tags: Tag[];
  notes: {
    doc: NotesDoc;
    wordCount: number;
    sections: SectionSummary[];
    lastEditedAt: string;
  } | null;
  figures: Map<string, FigureInfo>;
  highlights: HighlightInfo[];
  position: { index: number; total: number; prevId: string | null; nextId: string | null };
};

const DETAIL_SELECT = `
  id, title, authors, journal, volume, issue, pages, published_on, published_precision, doi, pmid,
  arxiv_id, source_url, status, starred, recommended, my_research, modified_at, created_at,
  cover_figure_id, ${PDF_COLUMNS},
  figures!figures_paper_id_owner_id_fkey ( id, image_path, label, title, caption, source_page, figure_type:figure_types ( name ) ),
  notes ( doc, word_count, sections_filled, last_edited_at ),
  highlights ( ${HIGHLIGHT_COLUMNS} ),
  paper_tags ( ${TAG_SELECT} )
` as const;

/** One paper with everything the entry page needs, or null if it doesn't exist (or isn't yours). */
export async function getPaperDetail(id: string): Promise<PaperDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();

  const [{ data: row, error }, { data: order, error: orderError }] = await Promise.all([
    supabase.from("papers").select(DETAIL_SELECT).eq("id", id).maybeSingle(),
    supabase.from("papers").select("id").order("modified_at", { ascending: false }).order("id"),
  ]);
  if (error) throw new Error(`Could not load this paper: ${error.message}`);
  if (orderError) throw new Error(`Could not load your library: ${orderError.message}`);
  if (!row) return null;

  const urls = await signFigurePaths(
    supabase,
    row.figures.map((f) => f.image_path),
  );
  const figures = new Map<string, FigureInfo>(
    row.figures.map((f) => [
      f.id,
      {
        id: f.id,
        url: urls.get(f.image_path) ?? null,
        label: f.label,
        title: f.title,
        caption: f.caption,
        figureType: one(f.figure_type)?.name ?? null,
        sourcePage: f.source_page,
      },
    ]),
  );

  const coverFigure = row.cover_figure_id ? figures.get(row.cover_figure_id) : undefined;
  const notes = one(row.notes);
  const ids = (order ?? []).map((r) => r.id);
  const index = ids.indexOf(row.id);

  return {
    id: row.id,
    title: row.title,
    authors: asAuthors(row.authors),
    journal: row.journal,
    volume: row.volume,
    issue: row.issue,
    pages: row.pages,
    publishedOn: row.published_on,
    publishedPrecision: row.published_precision,
    doi: row.doi,
    pmid: row.pmid,
    arxivId: row.arxiv_id,
    sourceUrl: row.source_url,
    status: row.status,
    starred: row.starred,
    recommended: row.recommended,
    myResearch: row.my_research,
    hasPdf: Boolean(row.pdf_path),
    pdf: toPdfInfo(row),
    modifiedAt: row.modified_at,
    createdAt: row.created_at,
    cover: coverFigure
      ? {
          figureId: coverFigure.id,
          url: coverFigure.url,
          label: coverFigure.label,
          title: coverFigure.title,
          caption: coverFigure.caption,
          figureType: coverFigure.figureType,
        }
      : null,
    tags: sortTags(row.paper_tags.map((pt) => toTag(pt.tags)).filter((t): t is Tag => Boolean(t))),
    notes: notes
      ? {
          doc: asNotesDoc(notes.doc),
          wordCount: notes.word_count,
          sections: asSections(notes.sections_filled),
          lastEditedAt: notes.last_edited_at,
        }
      : null,
    figures,
    highlights: sortHighlights(row.highlights),
    position: {
      index: index + 1,
      total: ids.length,
      prevId: index > 0 ? ids[index - 1]! : null,
      nextId: index >= 0 && index < ids.length - 1 ? ids[index + 1]! : null,
    },
  };
}

/** The signed-in user's entry template (ordered section titles). */
export async function getTemplate(): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("template").maybeSingle();
  const template = data?.template;
  return Array.isArray(template) ? template.filter((t): t is string => typeof t === "string") : [];
}
