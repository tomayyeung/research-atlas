import "server-only";

import { TAG_SELECT, toTag } from "@/lib/data/tags";
import { FIGURES_BUCKET } from "@/lib/data/storage";
import { sortTags, type Tag } from "@/lib/domain";
import { asAuthors } from "@/lib/format";
import { eachBlock } from "@/lib/notes/markdown/identity";
import { asNotesDoc, EMPTY_DOC, type NotesDoc } from "@/lib/notes/schema";
import type { ServerSupabase } from "@/lib/supabase/server";
import { toPdfImage } from "./image";
import type { ExportFigure, ExportImage, ExportInput, ExportOptions } from "./types";

/** Figure images downloaded at once. */
const DOWNLOAD_CONCURRENCY = 4;

const EXPORT_SELECT = `
  id, title, authors, journal, volume, issue, pages, published_on, published_precision, doi, pmid,
  arxiv_id, source_url, status,
  figures!figures_paper_id_owner_id_fkey ( id, image_path, label, caption ),
  notes ( doc ),
  paper_tags ( ${TAG_SELECT} )
` as const;

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function figureIdsIn(doc: NotesDoc): Set<string> {
  const ids = new Set<string>();
  eachBlock(doc.content, (node) => {
    if (node.type === "figure" && node.attrs.figureId) ids.add(node.attrs.figureId);
  });
  return ids;
}

/** Download a figure image with the user's session (Storage RLS applies). Null if it can't be used. */
async function loadFigureImage(supabase: ServerSupabase, path: string): Promise<ExportImage | null> {
  const { data, error } = await supabase.storage.from(FIGURES_BUCKET).download(path);
  if (error || !data) return null;
  try {
    return await toPdfImage(Buffer.from(await data.arrayBuffer()));
  } catch (err) {
    console.error(`Export: couldn't convert figure image ${path}`, err);
    return null;
  }
}

/**
 * Everything an exporter needs for one of the signed-in user's papers, or null if the paper
 * doesn't exist or isn't theirs (RLS hides other users' rows). Image bytes are only downloaded
 * when `images` is set, and only for figures the notes show.
 */
export async function loadExportInput(
  supabase: ServerSupabase,
  paperId: string,
  { images, options, now = new Date() }: { images: boolean; options: ExportOptions; now?: Date },
): Promise<ExportInput | null> {
  if (!isUuid(paperId)) return null;
  const { data: row, error } = await supabase.from("papers").select(EXPORT_SELECT).eq("id", paperId).maybeSingle();
  if (error) throw new Error(`Could not load this paper: ${error.message}`);
  if (!row) return null;

  const notes = one(row.notes);
  const doc = notes ? asNotesDoc(notes.doc) : EMPTY_DOC;
  const shown = images ? figureIdsIn(doc) : new Set<string>();
  const figures = await mapLimit(row.figures, DOWNLOAD_CONCURRENCY, async (f): Promise<ExportFigure> => ({
    id: f.id,
    label: f.label,
    caption: f.caption,
    image: shown.has(f.id) ? await loadFigureImage(supabase, f.image_path) : null,
  }));

  return {
    paper: {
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
      tags: sortTags(row.paper_tags.map((pt) => toTag(pt.tags)).filter((t): t is Tag => Boolean(t))).map((t) => ({
        name: t.name,
        type: t.type.name,
      })),
    },
    doc,
    figures: new Map(figures.map((f) => [f.id, f])),
    exportedAt: now,
    options,
  };
}
