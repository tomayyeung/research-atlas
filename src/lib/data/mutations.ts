import "server-only";

import { normalizeName } from "@/lib/domain";
import { processImageUpload } from "@/lib/images";
import type { ServerSupabase } from "@/lib/supabase/server";
import { FIGURES_BUCKET } from "./storage";

/** A tag type id that isn't one of the user's own (deleted meanwhile, or never theirs). */
export class UnknownTagTypeError extends Error {
  constructor() {
    super("That tag type no longer exists. Pick another type.");
  }
}

/**
 * The user's tag of this type and name (ignoring case), created if needed. Returns the tag id.
 * Done in SQL (ensure_tag) so the match uses lower(name) like the unique index (no LIKE wildcards)
 * and can't race with another tab. The composite foreign key rejects another user's type id.
 */
export async function ensureTag(supabase: ServerSupabase, name: string, typeId: string): Promise<string> {
  const { data, error } = await supabase.rpc("ensure_tag", { tag_type_id: typeId, tag_name: normalizeName(name) });
  if (error?.code === "23503") throw new UnknownTagTypeError();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ensure_tag returned no id");
  return data;
}

export async function linkTag(supabase: ServerSupabase, paperId: string, tagId: string) {
  const { error } = await supabase
    .from("paper_tags")
    .upsert({ paper_id: paperId, tag_id: tagId }, { onConflict: "paper_id,tag_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

/**
 * Validate an uploaded image (format, size, EXIF stripped), store it and add it to the paper's
 * figures. Path: figures/{owner}/{paper}/{random}.{ext} (storage RLS checks the owner prefix).
 */
export async function storeFigureImage(supabase: ServerSupabase, ownerId: string, paperId: string, file: File) {
  const image = await processImageUpload(file);
  const path = `${ownerId}/${paperId}/${crypto.randomUUID()}.${image.extension}`;

  const { error: uploadError } = await supabase.storage
    .from(FIGURES_BUCKET)
    .upload(path, image.buffer, { contentType: image.contentType, upsert: false });
  if (uploadError) throw new Error(uploadError.message);

  const { data: figure, error: figureError } = await supabase
    .from("figures")
    .insert({ paper_id: paperId, image_path: path, width: image.width, height: image.height, caption: "" })
    .select("id, image_path, label, caption, source_page")
    .single();
  if (figureError) {
    await supabase.storage.from(FIGURES_BUCKET).remove([path]);
    throw new Error(figureError.message);
  }
  return figure;
}

/** Store an uploaded image as a new figure of the paper and make it the cover. */
export async function uploadCover(supabase: ServerSupabase, ownerId: string, paperId: string, file: File) {
  const figure = await storeFigureImage(supabase, ownerId, paperId, file);

  const { error: coverError } = await supabase.from("papers").update({ cover_figure_id: figure.id }).eq("id", paperId);
  if (coverError) throw new Error(coverError.message);

  return figure.id;
}
