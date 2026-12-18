import { flattenExtensions, type Mark, type Node } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";

/*
 * StarterKit's individual extensions (Heading, Link, Code …) live in packages that aren't direct
 * dependencies, so they can't be imported by name. We need a few of them as base classes to
 * `.extend()` (to match the notes schema exactly), so we pull them out of the kit instead.
 */
const kit = flattenExtensions([StarterKit]);

function fromKit(name: string) {
  const extension = kit.find((e) => e.name === name);
  if (!extension) throw new Error(`StarterKit has no "${name}" extension`);
  return extension;
}

export const kitNode = (name: "heading") => fromKit(name) as Node;
export const kitMark = (name: "link" | "code") => fromKit(name) as Mark;
