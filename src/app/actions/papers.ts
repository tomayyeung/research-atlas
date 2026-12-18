"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getTemplate } from "@/lib/data/papers";
import { ensureTag, linkTag, uploadCover } from "@/lib/data/mutations";
import { DEFAULT_TEMPLATE, TAG_NAME_MAX } from "@/lib/domain";
import { ImageValidationError } from "@/lib/images";
import { lookupMetadata, type LookupResult } from "@/lib/metadata";
import { normalizeDoi } from "@/lib/metadata/identify";
import { blankDoc, templateDoc } from "@/lib/notes/builders";
import { deriveNotes } from "@/lib/notes/derive";
import { createClient } from "@/lib/supabase/server";
import { failure, SIGNED_OUT, uuid, type ActionResult } from "./shared";

/**
 * Mutations for papers. Every action re-checks the session (Server Actions are reachable by direct
 * POST) and runs with the user's own Supabase session, so RLS enforces ownership as well.
 */

const statusSchema = z.enum(["draft", "in_progress", "complete"]);
const flagSchema = z.enum(["starred", "recommended", "my_research"]);
const tagNameSchema = z
  .string()
  .trim()
  .min(1, "Tag name is required")
  .max(TAG_NAME_MAX, `Tag names are limited to ${TAG_NAME_MAX} characters`);

export async function setPaperStatus(paperId: string, status: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { error, count } = await supabase
      .from("papers")
      .update({ status: statusSchema.parse(status) }, { count: "exact" })
      .eq("id", uuid.parse(paperId));
    if (error) throw error;
    if (!count) return { ok: false, error: "Paper not found." };
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't change the status. Try again.");
  }
}

export async function setPaperFlag(paperId: string, flag: string, value: boolean): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const column = flagSchema.parse(flag);
    const on = z.boolean().parse(value);
    const patch =
      column === "starred" ? { starred: on } : column === "recommended" ? { recommended: on } : { my_research: on };
    const supabase = await createClient();
    const { error, count } = await supabase
      .from("papers")
      .update(patch, { count: "exact" })
      .eq("id", uuid.parse(paperId));
    if (error) throw error;
    if (!count) return { ok: false, error: "Paper not found." };
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't update the flag. Try again.");
  }
}

/** Tag a paper, reusing the user's tag of that type and name (any case) or creating it. */
export async function addPaperTag(paperId: string, name: string, typeId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const tagId = await ensureTag(supabase, tagNameSchema.parse(name), uuid.parse(typeId));
    await linkTag(supabase, uuid.parse(paperId), tagId);
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't add the tag. Try again.");
  }
}

export async function removePaperTag(paperId: string, tagId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from("paper_tags")
      .delete()
      .eq("paper_id", uuid.parse(paperId))
      .eq("tag_id", uuid.parse(tagId));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't remove the tag. Try again.");
  }
}

/** Create the paper's notes from the user's entry template, or as a blank page. */
export async function createNotes(paperId: string, mode: "blank" | "template"): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const titles = mode === "template" ? await getTemplate() : [];
    const doc = mode === "template" ? templateDoc(titles.length ? titles : DEFAULT_TEMPLATE) : blankDoc();
    const derived = deriveNotes(doc);
    const { error } = await supabase.from("notes").insert({
      paper_id: uuid.parse(paperId),
      doc,
      plain_text: derived.plainText,
      word_count: derived.wordCount,
      sections_filled: derived.sections,
    });
    if (error?.code === "23505") return { ok: false, error: "This paper already has notes." };
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't create the notes. Try again.");
  }
}

export async function replaceCover(formData: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const paperId = uuid.parse(formData.get("paperId"));
    const file = formData.get("cover");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image file." };

    const supabase = await createClient();
    const { data: paper } = await supabase.from("papers").select("id").eq("id", paperId).maybeSingle();
    if (!paper) return { ok: false, error: "Paper not found." };

    await uploadCover(supabase, user.id, paperId, file);
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't upload the cover image. Try again.");
  }
}

export async function lookupPaperMetadata(input: string): Promise<LookupResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Sign in again.", identifier: null };
  return lookupMetadata(z.string().max(2000).parse(input));
}

// ---------------------------------------------------------------------------
// Add paper
// ---------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const newPaperSchema = z.object({
  title: z.string().trim().min(1, "A title is required.").max(1000),
  authors: z
    .array(
      z.object({
        given: z.string().trim().max(200).nullable().optional(),
        family: z.string().trim().max(200).nullable().optional(),
        literal: z.string().trim().max(400).nullable().optional(),
      }),
    )
    .max(500),
  journal: optionalText(500),
  volume: optionalText(50),
  issue: optionalText(50),
  pages: optionalText(50),
  publishedOn: z
    .string()
    .trim()
    .regex(/^(\d{4})(-\d{2}(-\d{2})?)?$/, "Use YYYY, YYYY-MM or YYYY-MM-DD for the published date.")
    .or(z.literal(""))
    .optional(),
  doi: optionalText(300),
  pmid: z
    .string()
    .trim()
    .regex(/^\d{0,10}$/, "A PMID is a number.")
    .optional()
    .transform((v) => (v ? v : null)),
  arxivId: optionalText(50),
  sourceUrl: z
    .string()
    .trim()
    .max(2000)
    .refine((v) => v === "" || /^https?:\/\//i.test(v), "The source link must start with http:// or https://")
    .optional()
    .transform((v) => (v ? v : null)),
  tags: z.array(z.object({ name: tagNameSchema, typeId: uuid })).max(50),
});

export type NewPaperInput = z.input<typeof newPaperSchema>;

function parsePublished(value: string | undefined) {
  if (!value) return { published_on: null, published_precision: "day" as const };
  const [y, m, d] = value.split("-");
  if (!m) return { published_on: `${y}-01-01`, published_precision: "year" as const };
  if (!d) return { published_on: `${y}-${m}-01`, published_precision: "month" as const };
  return { published_on: value, published_precision: "day" as const };
}

/** Create a paper (status Draft, no notes) with optional cover image and tags. */
export async function createPaper(formData: FormData): Promise<ActionResult<{ id: string; warnings: string[] }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;

  let input: z.output<typeof newPaperSchema>;
  try {
    input = newPaperSchema.parse(JSON.parse(String(formData.get("paper") ?? "{}")));
  } catch (err) {
    return failure(err, "Some fields are invalid.");
  }

  const supabase = await createClient();
  const doi = input.doi ? normalizeDoi(input.doi) : null;

  if (doi) {
    // DOIs are stored normalized to lower case, so an exact match is enough.
    const { data: existing } = await supabase.from("papers").select("id").eq("doi", doi).maybeSingle();
    if (existing) return { ok: false, error: "This DOI is already in your library." };
  }

  const { data: paper, error } = await supabase
    .from("papers")
    .insert({
      title: input.title,
      authors: input.authors.filter((a) => a.family || a.given || a.literal),
      journal: input.journal,
      volume: input.volume,
      issue: input.issue,
      pages: input.pages,
      ...parsePublished(input.publishedOn),
      doi,
      pmid: input.pmid,
      arxiv_id: input.arxivId,
      source_url: input.sourceUrl ?? (doi ? `https://doi.org/${doi}` : null),
    })
    .select("id")
    .single();
  if (error?.code === "23505") return { ok: false, error: "This paper is already in your library." };
  if (error || !paper) return failure(error, "Couldn't save the paper. Try again.");

  const warnings: string[] = [];
  const failedTags: string[] = [];
  for (const tag of input.tags) {
    try {
      await linkTag(supabase, paper.id, await ensureTag(supabase, tag.name, tag.typeId));
    } catch (err) {
      console.error("createPaper: tag", err);
      failedTags.push(tag.name);
    }
  }
  if (failedTags.length) warnings.push(`These tags couldn't be saved: ${failedTags.join(", ")}.`);

  const cover = formData.get("cover");
  if (cover instanceof File && cover.size > 0) {
    try {
      await uploadCover(supabase, user.id, paper.id, cover);
    } catch (err) {
      warnings.push(err instanceof ImageValidationError ? err.message : "The cover image couldn't be uploaded.");
    }
  }

  refresh();
  // The paper exists even if tags or the cover failed; the client opens it and shows the warnings.
  return { ok: true, id: paper.id, warnings };
}
