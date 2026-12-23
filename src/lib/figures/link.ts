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
