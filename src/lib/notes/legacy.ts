import type { BlockNode, HeadingNode, NotesDoc } from "./schema";

/**
 * Notes created before 2026-12-24 began with a "Paper details" section and ended with "Tags":
 * level-2 headings marked `auto` (`"paper_details"` / `"tags"`), whose content came from the
 * paper's own fields. They were removed from notes, because the entry header and the exports
 * already show those fields. This converts a stored document:
 *
 * - an auto section with nothing written under it (only blank paragraphs) is dropped, heading and
 *   all;
 * - an auto section with writing under it keeps its heading as an ordinary section, so no text is
 *   ever lost.
 *
 * Applied whenever a stored document is read (notes and history versions), and by migration
 * 20261224000000_remove_auto_sections for the notes table. Keep the two in step.
 */
export function dropAutoSections(doc: NotesDoc): NotesDoc {
  if (!doc.content.some(isAutoHeading)) return doc;

  const content: BlockNode[] = [];
  let i = 0;
  while (i < doc.content.length) {
    const node = doc.content[i]!;
    if (!isAutoHeading(node)) {
      content.push(node);
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < doc.content.length && !isLevel2Heading(doc.content[end]!)) end += 1;
    if (doc.content.slice(i + 1, end).every(isBlankParagraph)) {
      i = end;
      continue;
    }
    const attrs: HeadingNode["attrs"] & { auto?: unknown } = { ...node.attrs };
    delete attrs.auto;
    content.push({ ...node, attrs });
    i += 1;
  }
  return { ...doc, content };
}

function isLevel2Heading(node: BlockNode): node is HeadingNode {
  return node.type === "heading" && node.attrs.level === 2;
}

function isAutoHeading(node: BlockNode): node is HeadingNode {
  return isLevel2Heading(node) && Boolean((node.attrs as { auto?: unknown }).auto);
}

/** A paragraph holding nothing but whitespace text (the migration uses the same rule). */
function isBlankParagraph(node: BlockNode): boolean {
  return node.type === "paragraph" && (node.content ?? []).every((n) => n.type === "text" && n.text.trim() === "");
}
