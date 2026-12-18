import "server-only";

import { sortTagTypes, type Tag, type TagColor, type TagType } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

/** PostgREST select for a tag with its type, as embedded under paper_tags. */
export const TAG_SELECT = "tags ( id, name, type:tag_types ( id, name, color, position ) )";

type TagTypeRow = { id: string; name: string; color: TagColor; position: number };
type TagRow = { id: string; name: string; type: TagTypeRow | TagTypeRow[] | null };

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Map an embedded tag row to a Tag (null if the row or its type is missing). */
export function toTag(row: TagRow | TagRow[] | null | undefined): Tag | null {
  const tag = one(row);
  const type = tag ? one(tag.type) : null;
  if (!tag || !type) return null;
  return { id: tag.id, name: tag.name, type };
}

export type TagOption = { id: string; name: string; typeId: string; count: number };
export type TagTypeOption = TagType & { tagCount: number };

/** Everything the tag editor needs: the user's types (in order) and tags with paper counts. */
export type TagOptions = { types: TagTypeOption[]; tags: TagOption[] };

export async function listTagOptions(): Promise<TagOptions> {
  const supabase = await createClient();
  const [types, tags] = await Promise.all([
    supabase.from("tag_types").select("id, name, color, position").order("position").order("created_at"),
    supabase.from("tags").select("id, name, type_id, paper_tags ( count )"),
  ]);
  if (types.error) throw new Error(`Could not load tag types: ${types.error.message}`);
  if (tags.error) throw new Error(`Could not load tags: ${tags.error.message}`);

  const tagOptions: TagOption[] = (tags.data ?? [])
    .map((t) => ({ id: t.id, name: t.name, typeId: t.type_id, count: t.paper_tags[0]?.count ?? 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const perType = new Map<string, number>();
  for (const t of tagOptions) perType.set(t.typeId, (perType.get(t.typeId) ?? 0) + 1);

  return {
    types: sortTagTypes((types.data ?? []).map((t) => ({ ...t, tagCount: perType.get(t.id) ?? 0 }))),
    tags: tagOptions,
  };
}

/** The user's tag types, in display order. */
export async function listTagTypes(): Promise<TagType[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tag_types")
    .select("id, name, color, position")
    .order("position")
    .order("created_at");
  if (error) throw new Error(`Could not load tag types: ${error.message}`);
  return sortTagTypes(data ?? []);
}
