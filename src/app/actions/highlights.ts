"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { HIGHLIGHT_COLUMNS, toHighlightInfo, type HighlightInfo } from "@/lib/data/papers";
import { MAX_HIGHLIGHT_NOTE, MAX_QUOTE, rectsSchema } from "@/lib/pdf/rects";
import { createClient } from "@/lib/supabase/server";
import { failure, SIGNED_OUT, uuid, type ActionResult } from "./shared";

/**
 * Highlights saved from the PDF viewer: page, normalized rects, quoted text, optional note and the
 * section it came from. RLS limits every statement to the caller's own rows.
 */

const quoteSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Select some text to highlight.")
      .max(MAX_QUOTE, `Highlights are limited to ${MAX_QUOTE.toLocaleString("en-US")} characters.`),
  );

const noteSchema = z
  .string()
  .trim()
  .max(
    MAX_HIGHLIGHT_NOTE,
    `Notes on highlights are limited to ${MAX_HIGHLIGHT_NOTE.toLocaleString("en-US")} characters.`,
  );

const sectionSchema = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .optional()
  .transform((v) => v || null);

const newHighlightSchema = z.object({
  /** Set when restoring a deleted highlight (undo), so quotes inserted from it keep their link. */
  id: uuid.optional(),
  paperId: uuid,
  page: z.number().int().min(1).max(10000),
  rects: rectsSchema,
  quote: quoteSchema,
  note: noteSchema.optional().default(""),
  sectionLabel: sectionSchema,
});

export type NewHighlight = z.input<typeof newHighlightSchema>;

export async function createHighlight(input: NewHighlight): Promise<ActionResult<{ highlight: HighlightInfo }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const h = newHighlightSchema.parse(input);
    const supabase = await createClient();
    const { data: paper } = await supabase.from("papers").select("pdf_page_count").eq("id", h.paperId).maybeSingle();
    if (!paper) return { ok: false, error: "Paper not found." };
    if (paper.pdf_page_count && h.page > paper.pdf_page_count)
      return { ok: false, error: "That page isn't in the PDF." };

    const { data, error } = await supabase
      .from("highlights")
      .insert({
        ...(h.id ? { id: h.id } : {}),
        paper_id: h.paperId,
        page: h.page,
        rects: h.rects,
        quote: h.quote,
        note: h.note,
        section_label: h.sectionLabel,
      })
      .select(HIGHLIGHT_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true, highlight: toHighlightInfo(data) };
  } catch (err) {
    return failure(err, "Couldn't save the highlight. Try again.");
  }
}

export async function updateHighlightNote(
  id: string,
  note: string,
): Promise<ActionResult<{ highlight: HighlightInfo }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("highlights")
      .update({ note: noteSchema.parse(note) })
      .eq("id", uuid.parse(id))
      .select(HIGHLIGHT_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { ok: false, error: "That highlight no longer exists." };
    refresh();
    return { ok: true, highlight: toHighlightInfo(data) };
  } catch (err) {
    return failure(err, "Couldn't save the note. Try again.");
  }
}

/** Delete a highlight; returns it so the caller can offer Undo (createHighlight with its id). */
export async function deleteHighlight(id: string): Promise<ActionResult<{ highlight: HighlightInfo | null }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("highlights")
      .delete()
      .eq("id", uuid.parse(id))
      .select(HIGHLIGHT_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true, highlight: data ? toHighlightInfo(data) : null };
  } catch (err) {
    return failure(err, "Couldn't delete the highlight. Try again.");
  }
}

/**
 * Save the position the viewer found for a highlight that had none (seeded or older highlights are
 * located by their quote text). Only fills empty rects; doesn't count as an edit.
 */
export async function anchorHighlight(id: string, rects: unknown): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const parsed = rectsSchema.min(1).parse(rects);
    const supabase = await createClient();
    const { error } = await supabase
      .from("highlights")
      .update({ rects: parsed })
      .eq("id", uuid.parse(id))
      .eq("rects", "[]");
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't save the highlight position.");
  }
}
