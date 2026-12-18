import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";

/**
 * After inserting a block, put the caret at the start of the paragraph that follows it (`after`,
 * default: after the selected node / the textblock holding the selection), adding an empty
 * paragraph if the next node is anything else — so typing continues below the block, in the same
 * section, instead of replacing a selected figure or renaming the next section's heading.
 */
export function moveCaretBelow(tr: Transaction, after?: number) {
  if (after === undefined) {
    const { selection } = tr;
    after = selection instanceof NodeSelection ? selection.to : selection.$to.after();
  }
  ensureParagraphAfter(tr, after);
  const $after = tr.doc.resolve(after);
  tr.setSelection(
    $after.nodeAfter?.type.name === "paragraph" ? TextSelection.create(tr.doc, after + 1) : Selection.near($after),
  );
}

/**
 * Make sure a paragraph follows the block that ends at `after` (not a heading, another block or
 * the end of the document), so leaving that block (↓, Enter on an empty line) stays in the
 * section. Returns whether one was added.
 */
export function ensureParagraphAfter(tr: Transaction, after: number): boolean {
  const $after = tr.doc.resolve(after);
  if ($after.nodeAfter?.type.name === "paragraph") return false;
  const paragraph = tr.doc.type.schema.nodes.paragraph!;
  if (!$after.parent.canReplaceWith($after.index(), $after.index(), paragraph)) return false;
  tr.insert(after, paragraph.create());
  return true;
}

/** Position of `node` (the very instance) in `doc`, or null. Inserted nodes keep their identity. */
export function findNodeInstance(doc: PMNode, node: PMNode): number | null {
  let found: number | null = null;
  doc.descendants((child, pos) => {
    if (found !== null) return false;
    if (child === node) {
      found = pos;
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Insert a block node at the selection (replacing an empty paragraph, or splitting the paragraph
 * the caret is in), then continue in a paragraph below it.
 */
export function insertBlockAndContinue(tr: Transaction, node: PMNode): boolean {
  tr.replaceSelectionWith(node, false);
  const pos = findNodeInstance(tr.doc, node);
  if (pos === null) return false;
  moveCaretBelow(tr, pos + node.nodeSize);
  return true;
}
