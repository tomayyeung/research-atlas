import { eachBlock } from "@/lib/notes/derive";
import type { BlockNode, FindingNode, NotesDoc } from "@/lib/notes/schema";

/**
 * Linking a figure to a finding from the Figures page. The notes doc is the source of truth for
 * these links (save_note syncs figures.finding_id from the Finding blocks' figureIds), so the
 * Figures page rewrites the doc rather than the column: otherwise the next notes save would undo
 * the change.
 *
 * Returns the doc with `figureId` removed from every finding and, when `findingNodeId` is given,
 * appended to that finding's figures. `found` is false when that finding isn't in the doc.
 */
export function setFigureFinding(
  doc: NotesDoc,
  figureId: string,
  findingNodeId: string | null,
): { doc: NotesDoc; changed: boolean; found: boolean } {
  let changed = false;
  let found = findingNodeId === null;

  const rewriteFinding = (node: FindingNode): FindingNode => {
    const current = node.attrs.figureIds ?? [];
    const isTarget = node.attrs.id === findingNodeId;
    if (isTarget) found = true;
    const without = current.filter((id) => id !== figureId);
    const next = isTarget ? [...without, figureId] : without;
    if (next.length === current.length && next.every((id, i) => id === current[i])) return node;
    changed = true;
    return { ...node, attrs: { ...node.attrs, figureIds: next } };
  };

  const rewrite = (node: BlockNode): BlockNode => {
    switch (node.type) {
      case "finding":
        return rewriteFinding(node);
      case "bulletList":
      case "orderedList":
      case "taskList":
        return {
          ...node,
          content: node.content.map((item) => ({ ...item, content: item.content.map(rewrite) })),
        } as BlockNode;
      case "blockquote":
        return { ...node, content: node.content.map(rewrite) };
      case "table":
        return {
          ...node,
          content: node.content.map((row) => ({
            ...row,
            content: row.content.map((cell) => ({ ...cell, content: cell.content.map(rewrite) })),
          })),
        };
      default:
        return node;
    }
  };

  const content = doc.content.map(rewrite);
  // A figure that's already on the target finding (and no other) is a no-op.
  return { doc: changed ? { ...doc, content } : doc, changed, found };
}

/**
 * Which finding each figure belongs to: the first Finding block (document order, any depth) that
 * lists it, the same rule save_note uses for figures.finding_id. Older notes can list a figure
 * under two findings; renderers show it only under its owner so every view agrees.
 */
export function figureOwners(blocks: BlockNode[]): Map<string, string> {
  const owners = new Map<string, string>();
  eachBlock(blocks, (node) => {
    if (node.type !== "finding") return;
    for (const id of node.attrs.figureIds ?? []) if (!owners.has(id)) owners.set(id, node.attrs.id);
  });
  return owners;
}

/** The figures a finding shows: its own list, without duplicates or figures owned by an earlier finding. */
export function ownedFigureIds(node: FindingNode, owners: Map<string, string>): string[] {
  return [...new Set(node.attrs.figureIds ?? [])].filter((id) => (owners.get(id) ?? node.attrs.id) === node.attrs.id);
}
