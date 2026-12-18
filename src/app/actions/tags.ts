"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { listTagOptions, type TagOptions } from "@/lib/data/tags";
import { nextTagColor, normalizeName, TAG_COLORS, TAG_TYPE_NAME_MAX, type TagColor } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";
import { failure, SIGNED_OUT, uuid, type ActionResult } from "./shared";

/**
 * Tag types are the user's own (brief §7, changed after the M1 review): every account starts with
 * "Topic" and the user creates, renames, recolors and deletes the rest. Mutations return the fresh
 * options so the tag editor updates without a second round trip.
 */

type OptionsResult = ActionResult<{ options: TagOptions }>;

const typeNameSchema = z
  .string()
  .transform(normalizeName)
  .pipe(
    z
      .string()
      .min(1, "Give the tag type a name.")
      .max(TAG_TYPE_NAME_MAX, `Tag type names are limited to ${TAG_TYPE_NAME_MAX} characters.`),
  );
const colorSchema = z.enum(TAG_COLORS.map((c) => c.value) as [TagColor, ...TagColor[]]);

const duplicateName = (name: string) => ({
  ok: false as const,
  error: `You already have a tag type called “${name}”.`,
});

/** The user's tag types and tags (with paper counts), for the tag editor. */
export async function getTagOptions(): Promise<OptionsResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    return { ok: true, options: await listTagOptions() };
  } catch (err) {
    return failure(err, "Couldn't load your tags. Try again.");
  }
}

export async function createTagType(
  name: string,
  color?: string,
): Promise<ActionResult<{ id: string; options: TagOptions }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let cleanName = "";
  try {
    cleanName = typeNameSchema.parse(name);
    const supabase = await createClient();
    const { data: existing, error: listError } = await supabase.from("tag_types").select("color, position");
    if (listError) throw listError;

    const { data, error } = await supabase
      .from("tag_types")
      .insert({
        name: cleanName,
        color: color === undefined ? nextTagColor(existing ?? []) : colorSchema.parse(color),
        position: Math.max(-1, ...(existing ?? []).map((t) => t.position)) + 1,
      })
      .select("id")
      .single();
    if (error?.code === "23505") return duplicateName(cleanName);
    if (error) throw error;
    return { ok: true, id: data.id, options: await listTagOptions() };
  } catch (err) {
    return failure(err, "Couldn't create the tag type. Try again.");
  }
}

export async function updateTagType(id: string, patch: { name?: string; color?: string }): Promise<OptionsResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let cleanName: string | undefined;
  try {
    cleanName = patch.name === undefined ? undefined : typeNameSchema.parse(patch.name);
    const update = {
      ...(cleanName !== undefined && { name: cleanName }),
      ...(patch.color !== undefined && { color: colorSchema.parse(patch.color) }),
    };
    if (Object.keys(update).length === 0) return { ok: true, options: await listTagOptions() };

    const supabase = await createClient();
    const { error, count } = await supabase
      .from("tag_types")
      .update(update, { count: "exact" })
      .eq("id", uuid.parse(id));
    if (error?.code === "23505" && cleanName) return duplicateName(cleanName);
    if (error) throw error;
    if (!count) return { ok: false, error: "That tag type no longer exists." };
    refresh();
    return { ok: true, options: await listTagOptions() };
  } catch (err) {
    return failure(err, "Couldn't save the tag type. Try again.");
  }
}

/**
 * Delete a tag type. With `moveTo`, its tags move to that type (merging with same-named tags
 * there); without it they are deleted and removed from every paper.
 */
export async function deleteTagType(id: string, moveTo: string | null): Promise<OptionsResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_tag_type", {
      tag_type_id: uuid.parse(id),
      ...(moveTo !== null && { move_to: uuid.parse(moveTo) }),
    });
    if (error?.code === "P0002") return { ok: false, error: "That tag type no longer exists." };
    if (error?.code === "P0001") return { ok: false, error: "You need at least one tag type." };
    if (error?.code === "22023") return { ok: false, error: "Choose another tag type to move the tags to." };
    if (error) throw error;
    refresh();
    return { ok: true, options: await listTagOptions() };
  } catch (err) {
    return failure(err, "Couldn't delete the tag type. Try again.");
  }
}
