import { normalizeName } from "@/lib/domain";

export type Suggestion = { id: string; name: string; count: number };

export type SuggestionList = {
  /** The user's existing tags of the selected type to offer, best first. */
  matches: Suggestion[];
  /** The typed name, normalized, when it would be a new tag of this type. */
  create: string | null;
  /** The typed name is already on the paper. */
  alreadyAdded: boolean;
};

function rank(name: string, q: string): number {
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.split(/[\s\-/(]+/).some((word) => word.startsWith(q))) return 2;
  return 3;
}

/**
 * Suggestions for the tag name box. With nothing typed, every unused tag of the type, most used
 * first; otherwise the tags containing the text, exact and prefix matches first. `applied` holds
 * the lower-cased names already on the paper for this type; those are never offered again.
 */
export function suggestTags(
  options: Suggestion[],
  query: string,
  applied: ReadonlySet<string>,
  limit = 50,
): SuggestionList {
  const typed = normalizeName(query);
  const q = typed.toLowerCase();
  const available = options.filter((o) => !applied.has(o.name.toLowerCase()));
  const matches = (q ? available.filter((o) => o.name.toLowerCase().includes(q)) : available)
    .map((o) => ({ o, r: q ? rank(o.name.toLowerCase(), q) : 0 }))
    .sort((a, b) => a.r - b.r || b.o.count - a.o.count || a.o.name.localeCompare(b.o.name))
    .slice(0, limit)
    .map(({ o }) => o);

  const alreadyAdded = q !== "" && applied.has(q);
  const exists = options.some((o) => o.name.toLowerCase() === q);
  return { matches, create: q && !exists && !alreadyAdded ? typed : null, alreadyAdded };
}
