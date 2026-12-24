import type { Database } from "@/lib/db/database.types";

export type PaperStatus = Database["public"]["Enums"]["paper_status"];

export const STATUSES: { value: PaperStatus; label: string; description: string; marker: string }[] = [
  { value: "draft", label: "Draft", description: "Just added — notes not started", marker: "bg-draft" },
  { value: "in_progress", label: "In progress", description: "Reading and taking notes", marker: "bg-warn" },
  { value: "complete", label: "Complete", description: "Finished with this paper", marker: "bg-ok" },
];

export function statusMeta(status: PaperStatus) {
  return STATUSES.find((s) => s.value === status) ?? STATUSES[0]!;
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export type TagColor = Database["public"]["Enums"]["tag_color"];

/** The design system's five tag colors (Figma names them after the old fixed types). */
export const TAG_COLORS: { value: TagColor; label: string }[] = [
  { value: "gray", label: "Gray" },
  { value: "blue", label: "Blue" },
  { value: "amber", label: "Amber" },
  { value: "violet", label: "Violet" },
  { value: "teal", label: "Teal" },
];

/** A user-defined tag type. Every account starts with "Topic"; the user creates the rest. */
export type TagType = { id: string; name: string; color: TagColor; position: number };

export type Tag = { id: string; name: string; type: TagType };

export const DEFAULT_TAG_TYPE = "Topic";
export const TAG_NAME_MAX = 80;
export const TAG_TYPE_NAME_MAX = 40;

/** Trim and collapse runs of whitespace, as tag and tag type names are stored. */
export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function sortTagTypes<T extends TagType>(types: T[]): T[] {
  return [...types].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

/** Tags ordered by their type (in the user's type order), then by name. */
export function sortTags<T extends Tag>(tags: T[]): T[] {
  return [...tags].sort(
    (a, b) =>
      a.type.position - b.type.position || a.type.name.localeCompare(b.type.name) || a.name.localeCompare(b.name),
  );
}

/** Color for a new tag type: the least used one, in palette order. */
export function nextTagColor(types: { color: TagColor }[]): TagColor {
  const used = new Map<TagColor, number>(TAG_COLORS.map((c) => [c.value, 0]));
  for (const t of types) used.set(t.color, (used.get(t.color) ?? 0) + 1);
  let best = TAG_COLORS[0]!.value;
  for (const { value } of TAG_COLORS) if (used.get(value)! < used.get(best)!) best = value;
  return best;
}

/**
 * Key-value rows the Library detail panel derives from tags (Organism, Methods). Tag types are
 * the user's own, so a row only appears when the user has a type with one of these names.
 */
export const DETAIL_TAG_ROWS = [
  { label: "Organism", typeNames: ["Organism", "Organisms", "Species"] },
  { label: "Methods", typeNames: ["Technique", "Techniques", "Method", "Methods"] },
] as const;

/** For each detail row the user has a matching type for: the paper's tag names in it (maybe none). */
export function detailTagRows(tags: Tag[], userTypes: TagType[]): { label: string; values: string[] }[] {
  return DETAIL_TAG_ROWS.flatMap((row) => {
    const wanted = new Set<string>(row.typeNames.map((n) => n.toLowerCase()));
    const typeIds = new Set(userTypes.filter((t) => wanted.has(t.name.toLowerCase())).map((t) => t.id));
    if (typeIds.size === 0) return [];
    return [{ label: row.label, values: tags.filter((t) => typeIds.has(t.type.id)).map((t) => t.name) }];
  });
}

// ---------------------------------------------------------------------------
// Flags
// ---------------------------------------------------------------------------

export type Flag = "starred" | "recommended" | "my_research";

export const FLAGS: {
  value: Flag;
  /** Shown when the flag is set ("Starred") and when it isn't ("Star"). */
  label: string;
  offLabel: string;
  icon: "star" | "thumbs-up" | "user";
  activeIcon: "star-filled" | "thumbs-up" | "user";
}[] = [
  { value: "starred", label: "Starred", offLabel: "Star", icon: "star", activeIcon: "star-filled" },
  { value: "recommended", label: "Recommended", offLabel: "Recommend", icon: "thumbs-up", activeIcon: "thumbs-up" },
  { value: "my_research", label: "My research", offLabel: "My research", icon: "user", activeIcon: "user" },
];

/** Sections of new notes; the paper's details and tags are shown by the entry header, not in notes. */
export const DEFAULT_TEMPLATE = [
  "Research question",
  "Hypothesis & objectives",
  "Methods",
  "Key findings",
  "Figures & images",
  "Interpretation",
  "Limitations",
  "Personal notes",
  "Related research",
];
