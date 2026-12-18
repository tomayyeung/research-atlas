import type { Node as PMNode } from "@tiptap/pm/model";
import { newId } from "@/lib/notes/builders";

/** Node types that carry a stable `id` attribute, and the id prefix each uses (see builders.ts). */
export function idPrefix(node: PMNode): string | null {
  switch (node.type.name) {
    case "heading":
      return node.attrs.level === 2 ? "sec" : "h";
    case "finding":
      return "fnd";
    case "figure":
      return "fig";
    case "footnote":
      return "fn";
    default:
      return null;
  }
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isSafeId(id: unknown): id is string {
  return typeof id === "string" && SAFE_ID.test(id);
}

export { newId };
