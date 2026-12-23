import "server-only";

import { figureUsage, type FigureUse } from "@/lib/figures/usage";
import type {
  CaptureRect,
  FigureFinding,
  FigureItem,
  FigurePaper,
  FiguresPageData,
  FigureType,
} from "@/lib/figures/model";
import { asAuthors, shortCitation, yearOf } from "@/lib/format";
import { asNotesDoc } from "@/lib/notes/schema";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { signFigurePaths } from "./storage";

/**
 * Server-side data for the Figures page (brief §6.8) and the figure tools elsewhere (capture in
 * the PDF viewer, cover pickers). Queries run with the user's session, so RLS limits everything
 * to their own rows.
 */

export const FIGURE_ITEM_COLUMNS =
  "id, paper_id, image_path, width, height, label, title, caption, interpretation, figure_type_id, source, source_page, capture_rect, finding_id, created_at" as const;

export type FigureRow = {
  id: string;
  paper_id: string;
  image_path: string;
  width: number | null;
  height: number | null;
  label: string | null;
  title: string;
  caption: string;
  interpretation: string;
  figure_type_id: string | null;
  source: "main" | "supplement";
  source_page: number | null;
  capture_rect: unknown;
  finding_id: string | null;
  created_at: string;
};

const isUnit = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

/** A stored capture_rect, or null if it's missing or malformed. */
export function parseCaptureRect(value: unknown): CaptureRect | null {
  if (!value || typeof value !== "object") return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (!isUnit(x) || !isUnit(y) || !isUnit(width) || !isUnit(height) || width === 0 || height === 0) return null;
  return { x, y, width, height };
}

export function toFigureItem(row: FigureRow, url: string | null, isCover: boolean): FigureItem {
  return {
    id: row.id,
    paperId: row.paper_id,
    url,
    width: row.width,
    height: row.height,
    label: row.label,
    title: row.title,
    caption: row.caption,
    interpretation: row.interpretation,
    typeId: row.figure_type_id,
    source: row.source,
    sourcePage: row.source_page,
    captureRect: parseCaptureRect(row.capture_rect),
    findingId: row.finding_id,
    isCover,
    createdAt: row.created_at,
  };
}

/** Figure rows → items with signed URLs. `coverIds` marks the ones that are their paper's cover. */
export async function toFigureItems(
  supabase: ServerSupabase,
  rows: FigureRow[],
  coverIds: Set<string>,
): Promise<FigureItem[]> {
  const urls = await signFigurePaths(
    supabase,
    rows.map((r) => r.image_path),
  );
  return rows.map((r) => toFigureItem(r, urls.get(r.image_path) ?? null, coverIds.has(r.id)));
}

/** The user's figure types in display order. */
export async function listFigureTypes(supabase?: ServerSupabase): Promise<FigureType[]> {
  const client = supabase ?? (await createClient());
  const { data, error } = await client
    .from("figure_types")
    .select("id, name, position")
    .order("position")
    .order("name");
  if (error) throw new Error(`Could not load your figure types: ${error.message}`);
  return data ?? [];
}

const PAPER_COLUMNS = `
  id, title, authors, journal, published_on, cover_figure_id, modified_at, pdf_path, pdf_page_count,
  notes ( id ),
  findings ( id, node_id, label, title, summary, position )
` as const;

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Everything the Figures page shows: all figures, all papers (newest modification first), types. */
export async function getFiguresPageData(): Promise<FiguresPageData> {
  const supabase = await createClient();
  const [papersResult, figuresResult, types] = await Promise.all([
    supabase.from("papers").select(PAPER_COLUMNS).order("modified_at", { ascending: false }).order("id"),
    supabase.from("figures").select(FIGURE_ITEM_COLUMNS).order("created_at").order("id"),
    listFigureTypes(supabase),
  ]);
  if (papersResult.error) throw new Error(`Could not load your papers: ${papersResult.error.message}`);
  if (figuresResult.error) throw new Error(`Could not load your figures: ${figuresResult.error.message}`);

  const papers: FigurePaper[] = (papersResult.data ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    citation: shortCitation(asAuthors(p.authors), yearOf(p.published_on)),
    journal: p.journal,
    hasPdf: Boolean(p.pdf_path),
    pdfPageCount: p.pdf_page_count,
    coverFigureId: p.cover_figure_id,
    hasNotes: Boolean(one(p.notes)),
    findings: [...p.findings]
      .sort((a, b) => a.position - b.position)
      .map((f): FigureFinding => ({ id: f.id, nodeId: f.node_id, label: f.label, title: f.title, summary: f.summary })),
    modifiedAt: p.modified_at,
  }));

  const coverIds = new Set(papers.map((p) => p.coverFigureId).filter((id): id is string => Boolean(id)));
  const figures = await toFigureItems(supabase, figuresResult.data ?? [], coverIds);
  return { figures, papers, types };
}

/** One figure as a FigureItem (fresh signed URL), or null if it doesn't exist or isn't yours. */
export async function getFigureItem(supabase: ServerSupabase, figureId: string): Promise<FigureItem | null> {
  const { data, error } = await supabase
    .from("figures")
    .select(`${FIGURE_ITEM_COLUMNS}, paper:papers!figures_paper_id_owner_id_fkey ( cover_figure_id )`)
    .eq("id", figureId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the figure: ${error.message}`);
  if (!data) return null;
  const isCover = one(data.paper)?.cover_figure_id === data.id;
  const [item] = await toFigureItems(supabase, [data], new Set(isCover ? [data.id] : []));
  return item ?? null;
}

/** Where the figure appears in its paper's notes ("Used in notes"). Empty without notes. */
export async function getFigureUsage(figureId: string): Promise<{ paperId: string; uses: FigureUse[] } | null> {
  const supabase = await createClient();
  const { data: figure, error } = await supabase.from("figures").select("paper_id").eq("id", figureId).maybeSingle();
  if (error) throw new Error(`Could not load the figure: ${error.message}`);
  if (!figure) return null;
  const { data: note, error: noteError } = await supabase
    .from("notes")
    .select("doc")
    .eq("paper_id", figure.paper_id)
    .maybeSingle();
  if (noteError) throw new Error(`Could not load the notes: ${noteError.message}`);
  return { paperId: figure.paper_id, uses: note ? figureUsage(asNotesDoc(note.doc), figureId) : [] };
}

/** Figures of one paper that were captured from its PDF (the viewer outlines them). */
export type CapturedRegion = { id: string; label: string | null; title: string; page: number; rect: CaptureRect };

export async function listCapturedRegions(supabase: ServerSupabase, paperId: string): Promise<CapturedRegion[]> {
  const { data, error } = await supabase
    .from("figures")
    .select("id, label, title, source, source_page, capture_rect")
    .eq("paper_id", paperId)
    .not("capture_rect", "is", null);
  if (error) throw new Error(`Could not load the captured figures: ${error.message}`);
  return (data ?? []).flatMap((f) => {
    const rect = parseCaptureRect(f.capture_rect);
    return rect && f.source === "main" && f.source_page
      ? [{ id: f.id, label: f.label, title: f.title, page: f.source_page, rect }]
      : [];
  });
}
