"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getFigureItem, getFigureUsage as readFigureUsage, listFigureTypes } from "@/lib/data/figures";
import { FigureInputError, STALE_FIGURE_REF, storeFigureImage } from "@/lib/data/mutations";
import { persistNote } from "@/lib/data/saveNote";
import { FIGURES_BUCKET } from "@/lib/data/storage";
import { normalizeName } from "@/lib/domain";
import { setFigureFinding } from "@/lib/figures/link";
import {
  MAX_FIGURE_CAPTION,
  MAX_FIGURE_INTERPRETATION,
  MAX_FIGURE_LABEL,
  MAX_FIGURE_TITLE,
  MAX_FIGURE_TYPE_NAME,
  type FigureItem,
  type FigureType,
} from "@/lib/figures/model";
import type { FigureUse } from "@/lib/figures/usage";
import { asNotesDoc } from "@/lib/notes/schema";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { failure, SIGNED_OUT, uuid, type ActionResult } from "./shared";

/**
 * Figures (brief §6.8, milestone M4): upload, capture from the PDF, edit details, cover, link to a
 * finding, and the user's own list of figure types. Every action runs with the user's session, so
 * RLS limits it to their own rows; composite foreign keys keep a figure's type, finding and cover
 * within the owner's (and the paper's) data.
 */

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const text = (max: number, what: string) =>
  z.string().max(max, `${what} is limited to ${max.toLocaleString("en-US")} characters.`);

/** A single line: whitespace runs collapse, ends trimmed. */
const line = (max: number, what: string) => z.string().transform(normalizeName).pipe(text(max, what));
/** Multi-line text: ends trimmed, Windows line breaks normalized. */
const block = (max: number, what: string) =>
  z
    .string()
    .transform((v) => v.replace(/\r\n?/g, "\n").trim())
    .pipe(text(max, what));

const pageSchema = z
  .number()
  .int("Pages are whole numbers.")
  .min(1, "Pages start at 1.")
  .max(10000, "That page number is too large.");

const unit = z.number().finite().min(0).max(1);
const captureRectSchema = z
  .object({ x: unit, y: unit, width: unit, height: unit })
  .refine((r) => r.width >= 0.005 && r.height >= 0.005, "The captured region is too small.")
  .refine((r) => r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001, "The captured region is off the page.");

const detailsSchema = z.object({
  label: line(MAX_FIGURE_LABEL, "The figure label").optional(),
  title: line(MAX_FIGURE_TITLE, "The title").optional(),
  caption: block(MAX_FIGURE_CAPTION, "The caption").optional(),
  interpretation: block(MAX_FIGURE_INTERPRETATION, "Your interpretation").optional(),
  typeId: uuid.nullable().optional(),
  source: z.enum(["main", "supplement"]).optional(),
  sourcePage: pageSchema.nullable().optional(),
});

export type FigureDetailsInput = z.input<typeof detailsSchema>;

/** Details → figures columns (only the ones given). An empty label is stored as null. */
function toColumns(details: z.output<typeof detailsSchema>) {
  return {
    ...(details.label !== undefined && { label: details.label || null }),
    ...(details.title !== undefined && { title: details.title }),
    ...(details.caption !== undefined && { caption: details.caption }),
    ...(details.interpretation !== undefined && { interpretation: details.interpretation }),
    ...(details.typeId !== undefined && { figure_type_id: details.typeId }),
    ...(details.source !== undefined && { source: details.source }),
    ...(details.sourcePage !== undefined && { source_page: details.sourcePage }),
  };
}

/** FormData text field: missing → undefined, so "not given" and "cleared" stay distinct. */
function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
}

function jsonField(formData: FormData, name: string): unknown {
  const value = field(formData, name);
  if (value === undefined || value === "") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    throw new FigureInputError("The figure details couldn't be read. Try again.");
  }
}

async function paperIdOf(supabase: ServerSupabase, figureId: string): Promise<string | null> {
  const { data, error } = await supabase.from("figures").select("paper_id").eq("id", figureId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.paper_id ?? null;
}

const NOT_FOUND = { ok: false as const, error: "That figure no longer exists." };

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

/**
 * Add a figure to a paper from an image file: "Upload figure" on the Figures page, and "Capture
 * figure" in the PDF viewer (which sends the cropped region as a PNG plus `captureRect`).
 *
 * FormData: paperId, image (File), and optionally label, title, caption, interpretation,
 * typeId ("" for none), source ("main" | "supplement"), sourcePage, captureRect (JSON).
 * The image is validated, re-encoded and stripped of metadata like every other upload.
 */
export async function uploadFigure(formData: FormData): Promise<ActionResult<{ figure: FigureItem }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const paperId = uuid.parse(formData.get("paperId"));
    const image = formData.get("image");
    if (!(image instanceof File) || image.size === 0) return { ok: false, error: "Choose an image to upload." };

    const typeId = field(formData, "typeId");
    const page = field(formData, "sourcePage");
    const details = detailsSchema.parse({
      label: field(formData, "label"),
      title: field(formData, "title"),
      caption: field(formData, "caption"),
      interpretation: field(formData, "interpretation"),
      typeId: typeId === undefined ? undefined : typeId || null,
      source: field(formData, "source"),
      sourcePage: page === undefined || page === "" ? undefined : Number(page),
    });
    const rawRect = jsonField(formData, "captureRect");
    const captureRect = rawRect === undefined ? undefined : captureRectSchema.parse(rawRect);
    if (captureRect && !details.sourcePage) {
      return { ok: false, error: "A captured figure needs the page it came from." };
    }

    const supabase = await createClient();
    const row = await storeFigureImage(supabase, user.id, paperId, image, {
      ...toColumns(details),
      ...(captureRect && { capture_rect: captureRect }),
    });
    const figure = await getFigureItem(supabase, row.id);
    if (!figure) throw new Error("The new figure couldn't be read back.");
    refresh();
    return { ok: true, figure };
  } catch (err) {
    return failure(err, "Couldn't add the figure. Try again.");
  }
}

/** Edit a figure's details (label, title, caption, interpretation, type, source, page). */
export async function updateFigure(
  figureId: string,
  details: FigureDetailsInput,
): Promise<ActionResult<{ figure: FigureItem }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(figureId);
    const columns = toColumns(detailsSchema.parse(details));
    const supabase = await createClient();
    if (Object.keys(columns).length > 0) {
      const { error, count } = await supabase.from("figures").update(columns, { count: "exact" }).eq("id", id);
      if (error?.code === "23503") return { ok: false, error: STALE_FIGURE_REF };
      if (error) throw error;
      if (!count) return NOT_FOUND;
    }
    const figure = await getFigureItem(supabase, id);
    if (!figure) return NOT_FOUND;
    refresh();
    return { ok: true, figure };
  } catch (err) {
    return failure(err, "Couldn't save the figure. Try again.");
  }
}

/**
 * Delete a figure and its image. If it was the paper's cover, the paper has no cover afterwards.
 * Image blocks in the notes that showed it keep their caption and show that the image is gone.
 */
export async function deleteFigure(figureId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("figures")
      .delete()
      .eq("id", uuid.parse(figureId))
      .select("image_path")
      .maybeSingle();
    if (error) throw error;
    if (!data) return NOT_FOUND;
    const { error: storageError } = await supabase.storage.from(FIGURES_BUCKET).remove([data.image_path]);
    if (storageError) console.error("deleteFigure: couldn't remove the image file", storageError);
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't delete the figure. Try again.");
  }
}

/**
 * "Cover image for this paper" (exactly one cover per paper): on makes this figure the cover,
 * replacing the previous one; off removes it, leaving the paper without a cover.
 */
export async function setFigureCover(figureId: string, cover: boolean): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(figureId);
    const supabase = await createClient();
    const paperId = await paperIdOf(supabase, id);
    if (!paperId) return NOT_FOUND;
    const query = supabase
      .from("papers")
      .update({ cover_figure_id: cover ? id : null })
      .eq("id", paperId);
    const { error } = await (cover ? query : query.eq("cover_figure_id", id));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't change the cover. Try again.");
  }
}

/**
 * Link a figure to one of its paper's findings, or unlink it (`findingId` null). The notes doc is
 * the source of truth for these links, so this rewrites the Finding blocks in the notes (through
 * save_note, which re-syncs figures.finding_id). An editor open in another tab will see a
 * "changed elsewhere" conflict on its next save, like any other concurrent edit.
 */
export async function linkFigureToFinding(
  figureId: string,
  findingId: string | null,
): Promise<ActionResult<{ findingId: string | null }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(figureId);
    const target = findingId === null ? null : uuid.parse(findingId);
    const supabase = await createClient();
    const paperId = await paperIdOf(supabase, id);
    if (!paperId) return NOT_FOUND;

    let nodeId: string | null = null;
    if (target) {
      const { data, error } = await supabase
        .from("findings")
        .select("node_id")
        .eq("id", target)
        .eq("paper_id", paperId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return { ok: false, error: "That finding is no longer in the notes. Reload the page." };
      nodeId = data.node_id;
    }

    // Retry once if the notes change between reading and saving (an autosave in another tab).
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data: note, error } = await supabase
        .from("notes")
        .select("doc, revision")
        .eq("paper_id", paperId)
        .maybeSingle();
      if (error) throw error;
      if (!note) {
        if (!target) return { ok: true, findingId: null };
        return { ok: false, error: "This paper has no notes yet, so there are no findings to link to." };
      }

      const result = setFigureFinding(asNotesDoc(note.doc), id, nodeId);
      if (!result.found) return { ok: false, error: "That finding is no longer in the notes. Reload the page." };
      if (!result.changed) return { ok: true, findingId: target };

      const saved = await persistNote(supabase, {
        paperId,
        doc: result.doc,
        expectedRevision: note.revision,
        snapshot: "auto",
      });
      if (saved.ok) {
        refresh();
        return { ok: true, findingId: target };
      }
      if (!saved.conflict) return { ok: false, error: saved.error };
    }
    return { ok: false, error: "The notes are being edited elsewhere. Try again in a moment." };
  } catch (err) {
    return failure(err, "Couldn't link the figure. Try again.");
  }
}

/** Where the figure appears in its paper's notes ("Used in notes" in the detail panel). */
export async function getFigureUsage(figureId: string): Promise<ActionResult<{ paperId: string; uses: FigureUse[] }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const usage = await readFigureUsage(uuid.parse(figureId));
    if (!usage) return NOT_FOUND;
    return { ok: true, ...usage };
  } catch (err) {
    return failure(err, "Couldn't load where this figure is used.");
  }
}

// ---------------------------------------------------------------------------
// Figure types (the user's own list, like tag types)
// ---------------------------------------------------------------------------

type TypesResult = ActionResult<{ types: FigureType[] }>;

const typeNameSchema = z
  .string()
  .transform(normalizeName)
  .pipe(
    z
      .string()
      .min(1, "Give the figure type a name.")
      .max(MAX_FIGURE_TYPE_NAME, `Figure type names are limited to ${MAX_FIGURE_TYPE_NAME} characters.`),
  );

const duplicateType = (name: string) => ({
  ok: false as const,
  error: `You already have a figure type called “${name}”.`,
});

export async function getFigureTypes(): Promise<TypesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    return { ok: true, types: await listFigureTypes() };
  } catch (err) {
    return failure(err, "Couldn't load your figure types. Try again.");
  }
}

export async function createFigureType(name: string): Promise<ActionResult<{ id: string; types: FigureType[] }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let cleanName = "";
  try {
    cleanName = typeNameSchema.parse(name);
    const supabase = await createClient();
    const { data: existing, error: listError } = await supabase.from("figure_types").select("position");
    if (listError) throw listError;
    const { data, error } = await supabase
      .from("figure_types")
      .insert({ name: cleanName, position: Math.max(-1, ...(existing ?? []).map((t) => t.position)) + 1 })
      .select("id")
      .single();
    if (error?.code === "23505") return duplicateType(cleanName);
    if (error) throw error;
    return { ok: true, id: data.id, types: await listFigureTypes(supabase) };
  } catch (err) {
    return failure(err, "Couldn't create the figure type. Try again.");
  }
}

export async function renameFigureType(id: string, name: string): Promise<TypesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let cleanName = "";
  try {
    cleanName = typeNameSchema.parse(name);
    const supabase = await createClient();
    const { error, count } = await supabase
      .from("figure_types")
      .update({ name: cleanName }, { count: "exact" })
      .eq("id", uuid.parse(id));
    if (error?.code === "23505") return duplicateType(cleanName);
    if (error) throw error;
    if (!count) return { ok: false, error: "That figure type no longer exists." };
    refresh();
    return { ok: true, types: await listFigureTypes(supabase) };
  } catch (err) {
    return failure(err, "Couldn't rename the figure type. Try again.");
  }
}

/** Delete a figure type. Its figures keep everything else and just have no type afterwards. */
export async function deleteFigureType(id: string): Promise<TypesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { error, count } = await supabase.from("figure_types").delete({ count: "exact" }).eq("id", uuid.parse(id));
    if (error) throw error;
    if (!count) return { ok: false, error: "That figure type no longer exists." };
    refresh();
    return { ok: true, types: await listFigureTypes(supabase) };
  } catch (err) {
    return failure(err, "Couldn't delete the figure type. Try again.");
  }
}

/** Save a new display order: `ids` is the user's types in the order they should appear. */
export async function reorderFigureTypes(ids: string[]): Promise<TypesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const order = z.array(uuid).max(500).parse(ids);
    const supabase = await createClient();
    const { error } = await supabase.rpc("reorder_figure_types", { p_ids: order });
    if (error) throw error;
    refresh();
    return { ok: true, types: await listFigureTypes(supabase) };
  } catch (err) {
    return failure(err, "Couldn't reorder the figure types. Try again.");
  }
}
