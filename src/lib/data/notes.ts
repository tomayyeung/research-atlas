import "server-only";

import { DEFAULT_TEMPLATE } from "@/lib/domain";
import { asAuthors, shortCitation, yearOf } from "@/lib/format";
import { templateDoc } from "@/lib/notes/builders";
import { asNotesDoc, type NotesDoc } from "@/lib/notes/schema";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import {
  getTemplate,
  HIGHLIGHT_COLUMNS,
  PDF_COLUMNS,
  sortHighlights,
  toPdfInfo,
  type HighlightInfo,
  type PdfInfo,
} from "./papers";
import { signFigurePaths } from "./storage";

/**
 * Server-side reads for the notes editor and version history. Queries run with the signed-in
 * user's session, so RLS limits them to their own papers (another user's id reads as missing).
 */

export type NoteVersionReason =
  "auto" | "done" | "leave" | "restore" | "before_restore" | "discard" | "overwritten" | "legacy";

export type NoteVersionSummary = {
  id: string;
  createdAt: string;
  reason: NoteVersionReason;
  /** Null for versions saved before word counts were recorded. */
  wordCount: number | null;
};

export type NoteVersion = {
  id: string;
  paperId: string;
  doc: NotesDoc;
  createdAt: string;
  reason: NoteVersionReason;
};

/** A figure of the paper as the editor shows it (Image picker, figure blocks). */
export type EditorFigureData = {
  id: string;
  /** Signed URL (valid for an hour), or null if signing failed. */
  url: string | null;
  label: string | null;
  title: string;
  caption: string;
  /** Page in the paper's PDF (null for supplement figures, whose pages aren't in it). */
  page: number | null;
};

export type EditorPageData = {
  paper: {
    id: string;
    title: string;
    /** "Lee et al. 2023" */
    citation: string;
    journal: string | null;
    /** Page range as stored, e.g. "2541–2558". */
    pages: string | null;
    /** The attached PDF, or null. */
    pdf: PdfInfo | null;
  };
  notes: {
    doc: NotesDoc;
    /** Pass back as expectedRevision on the next save. 0 = never saved from the editor. */
    revision: number;
    /** False when the paper has no notes yet and `doc` is a fresh (unsaved) template. */
    exists: boolean;
    lastEditedAt: string | null;
  };
  figures: EditorFigureData[];
  /** Ordered by page, then creation. */
  highlights: HighlightInfo[];
};

const REASONS = new Set<string>([
  "auto",
  "done",
  "leave",
  "restore",
  "before_restore",
  "discard",
  "overwritten",
  "legacy",
]);

function asReason(value: string): NoteVersionReason {
  return REASONS.has(value) ? (value as NoteVersionReason) : "legacy";
}

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

type FigureRow = {
  id: string;
  image_path: string;
  label: string | null;
  title: string;
  caption: string;
  source?: "main" | "supplement";
  source_page: number | null;
};

/** Attach signed URLs to figure rows. */
export async function toEditorFigures(supabase: ServerSupabase, rows: FigureRow[]): Promise<EditorFigureData[]> {
  const urls = await signFigurePaths(
    supabase,
    rows.map((f) => f.image_path),
  );
  return rows.map((f) => ({
    id: f.id,
    url: urls.get(f.image_path) ?? null,
    label: f.label,
    title: f.title,
    caption: f.caption,
    // Page chips link into the paper's PDF, which has no supplement pages.
    page: f.source === "supplement" ? null : f.source_page,
  }));
}

const FIGURE_COLUMNS = "id, image_path, label, title, caption, source, source_page, created_at";

const byCreation = (a: { created_at: string; id: string }, b: { created_at: string; id: string }) =>
  a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/** The paper's figures with signed URLs, oldest first. Empty if the paper isn't the user's. */
export async function getEditorFigures(paperId: string): Promise<EditorFigureData[]> {
  if (!isUuid(paperId)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("figures").select(FIGURE_COLUMNS).eq("paper_id", paperId);
  if (error) throw new Error(`Could not load the figures: ${error.message}`);
  return toEditorFigures(supabase, [...data].sort(byCreation));
}

const EDITOR_SELECT = `
  id, title, authors, published_on, journal, pages, ${PDF_COLUMNS},
  notes ( doc, revision, last_edited_at ),
  figures!figures_paper_id_owner_id_fkey ( ${FIGURE_COLUMNS} ),
  highlights ( ${HIGHLIGHT_COLUMNS} )
` as const;

/**
 * Everything the editor needs for one paper, or null if it doesn't exist (or isn't the user's).
 * A paper without notes opens on the user's entry template, unsaved until the first edit.
 */
export async function getEditorData(paperId: string): Promise<EditorPageData | null> {
  if (!isUuid(paperId)) return null;
  const supabase = await createClient();
  const { data: row, error } = await supabase.from("papers").select(EDITOR_SELECT).eq("id", paperId).maybeSingle();
  if (error) throw new Error(`Could not load this paper: ${error.message}`);
  if (!row) return null;

  const notes = one(row.notes);
  let doc: NotesDoc;
  if (notes) {
    doc = asNotesDoc(notes.doc);
  } else {
    const titles = await getTemplate();
    doc = templateDoc(titles.length ? titles : DEFAULT_TEMPLATE);
  }

  return {
    paper: {
      id: row.id,
      title: row.title,
      citation: shortCitation(asAuthors(row.authors), yearOf(row.published_on)),
      journal: row.journal,
      pages: row.pages,
      pdf: toPdfInfo(row),
    },
    notes: {
      doc,
      revision: notes?.revision ?? 0,
      exists: Boolean(notes),
      lastEditedAt: notes?.last_edited_at ?? null,
    },
    figures: await toEditorFigures(supabase, [...row.figures].sort(byCreation)),
    highlights: sortHighlights(row.highlights),
  };
}

/** The paper's saved versions, newest first. Empty if it has none (or isn't the user's). */
export async function readNoteVersions(paperId: string): Promise<NoteVersionSummary[]> {
  if (!isUuid(paperId)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("note_versions")
    .select("id, created_at, reason, word_count, notes!inner ( paper_id )")
    .eq("notes.paper_id", paperId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error(`Could not load the version history: ${error.message}`);
  return data.map((v) => ({
    id: v.id,
    createdAt: v.created_at,
    reason: asReason(v.reason),
    wordCount: v.word_count,
  }));
}

/** One saved version with its document, or null if it doesn't exist (or isn't the user's). */
export async function readNoteVersion(versionId: string): Promise<NoteVersion | null> {
  if (!isUuid(versionId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("note_versions")
    .select("id, doc, created_at, reason, notes!inner ( paper_id )")
    .eq("id", versionId)
    .maybeSingle();
  if (error) throw new Error(`Could not load this version: ${error.message}`);
  const note = one(data?.notes);
  if (!data || !note) return null;
  return {
    id: data.id,
    paperId: note.paper_id,
    doc: asNotesDoc(data.doc),
    createdAt: data.created_at,
    reason: asReason(data.reason),
  };
}
