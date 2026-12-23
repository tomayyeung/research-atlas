"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { ensureTag, linkTag, uploadCover } from "@/lib/data/mutations";
import { getTemplate } from "@/lib/data/papers";
import { PDFS_BUCKET } from "@/lib/data/pdf";
import { FIGURES_BUCKET } from "@/lib/data/storage";
import { DEFAULT_TEMPLATE, TAG_NAME_MAX } from "@/lib/domain";
import { ImageValidationError } from "@/lib/images";
import { lookupMetadata, type LookupResult } from "@/lib/metadata";
import {
  checkPaperDetails,
  detailsColumns,
  duplicateMessage,
  paperDetailsSchema,
  type DetailField,
  type PaperDetailsInput,
} from "@/lib/paper-details";
import { blankDoc, templateDoc } from "@/lib/notes/builders";
import { deriveNotes } from "@/lib/notes/derive";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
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

/**
 * Fetch details for a DOI, PMID, PMCID, arXiv ID or article link. Links without an identifier are
 * read server-side (public hosts only) for the identifiers and citation tags on the page.
 */
export async function lookupPaperMetadata(input: string): Promise<LookupResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Sign in again.", identifier: null };
  const parsed = z.string().max(2000).safeParse(input);
  if (!parsed.success) return { ok: false, error: "That identifier or link is too long.", identifier: null };
  return lookupMetadata(parsed.data);
}

// ---------------------------------------------------------------------------
// Add paper, edit details, delete
// ---------------------------------------------------------------------------

const newPaperSchema = paperDetailsSchema.extend({
  tags: z.array(z.object({ name: tagNameSchema, typeId: uuid })).max(50),
});

export type NewPaperInput = z.input<typeof newPaperSchema>;

/**
 * Another of the user's papers with this DOI or PMID (RLS limits the search to their own), as the
 * error to show. DOIs are stored normalized to lower case, so an exact match is enough; the unique
 * indexes still catch anything this misses (see uniqueViolation).
 */
async function findDuplicate(
  supabase: ServerSupabase,
  ids: { doi: string | null; pmid: string | null },
  exceptId?: string,
): Promise<{ field: "doi" | "pmid"; error: string } | null> {
  for (const field of ["doi", "pmid"] as const) {
    const value = ids[field];
    if (!value) continue;
    let query = supabase.from("papers").select("title").eq(field, value);
    if (exceptId) query = query.neq("id", exceptId);
    const { data } = await query.limit(1).maybeSingle();
    if (data) return { field, error: duplicateMessage(field, data.title) };
  }
  return null;
}

/** A unique-index violation on papers, as a message for the field it concerns. */
function uniqueViolation(message: string): { field: "doi" | "pmid" | null; error: string } {
  if (message.includes("papers_owner_doi_key")) return { field: "doi", error: "This DOI is already in your library." };
  if (message.includes("papers_owner_pmid_key"))
    return { field: "pmid", error: "This PMID is already in your library." };
  return { field: null, error: "This paper is already in your library." };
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
  const duplicate = await findDuplicate(supabase, input);
  if (duplicate) return { ok: false, error: duplicate.error };

  const { data: paper, error } = await supabase.from("papers").insert(detailsColumns(input)).select("id").single();
  if (error?.code === "23505") return { ok: false, error: uniqueViolation(error.message).error };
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

/** Like ActionResult, with the field an error belongs to (shown next to it) when there is one. */
export type DetailsResult = { ok: true } | { ok: false; error: string; field?: DetailField };

/**
 * Edit Details: replace a paper's bibliographic details (validated like Add paper). Another paper
 * with the same DOI or PMID is an error that names it.
 */
export async function updatePaperDetails(paperId: string, details: PaperDetailsInput): Promise<DetailsResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const id = uuid.safeParse(paperId);
  if (!id.success) return { ok: false, error: "Paper not found." };
  const checked = checkPaperDetails(details);
  if (!checked.ok) return { ok: false, error: checked.error, field: checked.field ?? undefined };

  try {
    const supabase = await createClient();
    const duplicate = await findDuplicate(supabase, checked.details, id.data);
    if (duplicate) return { ok: false, ...duplicate };

    const { error, count } = await supabase
      .from("papers")
      .update(detailsColumns(checked.details), { count: "exact" })
      .eq("id", id.data);
    if (error?.code === "23505") {
      const { field, error: message } = uniqueViolation(error.message);
      return { ok: false, error: message, field: field ?? undefined };
    }
    if (error) throw error;
    if (!count) return { ok: false, error: "Paper not found. It may have been deleted." };
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't save the details. Try again.");
  }
}

/** Every file under {owner}/{paper}/ in a bucket (listed a page at a time). */
async function listPaperFiles(supabase: ServerSupabase, bucket: string, folder: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: LIST_PAGE, offset });
    if (error) throw new Error(`${bucket}: ${error.message}`);
    paths.push(...data.map((f) => `${folder}/${f.name}`));
    if (data.length < LIST_PAGE) return paths;
  }
}

const LIST_PAGE = 1000;

/**
 * Delete a paper. Its notes (with version history), findings, figures, highlights, PDF page text,
 * tag links, comments and share links cascade with the row; the tags themselves stay. Then its
 * files go from both buckets ({owner}/{paper}/ in figures and pdfs): best-effort, since the paper
 * is already gone, so a storage problem is logged rather than reported.
 */
export async function deletePaper(paperId: string): Promise<ActionResult<{ title: string }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(paperId);
    const supabase = await createClient();
    const { data: paper } = await supabase.from("papers").select("title").eq("id", id).maybeSingle();
    if (!paper) return { ok: false, error: "Paper not found. It may have been deleted already." };

    const { error, count } = await supabase.from("papers").delete({ count: "exact" }).eq("id", id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Paper not found. It may have been deleted already." };

    const folder = `${user.id}/${id}`;
    for (const bucket of [FIGURES_BUCKET, PDFS_BUCKET]) {
      try {
        const paths = await listPaperFiles(supabase, bucket, folder);
        for (let i = 0; i < paths.length; i += LIST_PAGE) {
          const { error: removeError } = await supabase.storage.from(bucket).remove(paths.slice(i, i + LIST_PAGE));
          if (removeError) throw new Error(`${bucket}: ${removeError.message}`);
        }
      } catch (err) {
        console.error(`deletePaper: couldn't remove the files of paper ${id}`, err);
      }
    }
    // No refresh(): it would re-render this paper's page as "not found" before the client leaves
    // it. The client refreshes once it has (DeletePaperDialog, LibraryView).
    return { ok: true, title: paper.title };
  } catch (err) {
    return failure(err, "Couldn't delete the paper. Try again.");
  }
}
