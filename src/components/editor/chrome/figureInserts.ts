import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection, type EditorState } from "@tiptap/pm/state";
import { clampText, MAX_CAPTION } from "@/lib/notes/limits";
import type { SavedCursor } from "@/lib/pending-insert";
import type { EditorFigure } from "../EditorDataContext";
import type { FigureAttrs } from "../extensions/figure";
import { comparableSize, insertionPoint } from "./quotes";

/*
 * Figures arriving from elsewhere: "Insert into notes" on the Figures page (queued, inserted when
 * the editor loads, like quotes from the PDF viewer) and "Open in notes" (`?block=`: select a
 * figure, finding or heading of the notes).
 */

/**
 * A figure block's attributes for one of the paper's figures: the figure's caption (or, without
 * one, its title) and its page. Values the block already has (`current`) win.
 */
export function figureNodeAttrs(
  figure: Pick<EditorFigure, "id" | "caption" | "title" | "sourcePage">,
  current: Partial<Pick<FigureAttrs, "caption" | "page">> = {},
): Pick<FigureAttrs, "figureId" | "caption" | "page"> {
  return {
    figureId: figure.id,
    caption: clampText(current.caption || figure.caption.trim() || figure.title.trim(), MAX_CAPTION),
    page: current.page ?? figure.sourcePage ?? null,
  };
}

/** Position of the `type` block right before the caret's block (where an insert leaves the caret), or null. */
export function blockBeforeCaret(state: EditorState, type: string): number | null {
  const { $from } = state.selection;
  if ($from.depth < 1) return null;
  const end = $from.before();
  const before = state.doc.resolve(end).nodeBefore;
  return before?.type.name === type ? end - before.nodeSize : null;
}

/**
 * Insert a figure block for one of the paper's figures at the selection. From the middle of a
 * paragraph it goes after the paragraph rather than splitting it, and it never replaces a selected
 * block; the caret ends up below it. Returns the figure's position, or null.
 */
export function insertFigureBlock(editor: Editor, figure: EditorFigure, { focus = true } = {}): number | null {
  const chain = focus ? editor.chain().focus() : editor.chain();
  const inserted = chain
    .command(({ tr }) => {
      const { selection } = tr;
      if (selection instanceof NodeSelection) {
        // Right after the selected block, not in whatever textblock follows (that could be the
        // next section's heading): an empty paragraph there, which the figure then replaces.
        const after = selection.to;
        tr.insert(after, tr.doc.type.schema.nodes.paragraph!.create());
        tr.setSelection(TextSelection.create(tr.doc, after + 1));
      }
      const { $to } = tr.selection;
      if ($to.parent.isTextblock && $to.parent.content.size > 0) {
        tr.setSelection(TextSelection.create(tr.doc, $to.end()));
      }
      return true;
    })
    .insertFigure(figureNodeAttrs(figure))
    .run();
  return inserted ? blockBeforeCaret(editor.state, "figure") : null;
}

/**
 * Insert queued figures, in order, at the selection (the caller places it). Ids that aren't among
 * the paper's figures (deleted since) are skipped. Returns the first figure's position and the
 * figures inserted.
 */
export function insertQueuedFigures(
  editor: Editor,
  figureIds: string[],
  figures: EditorFigure[],
): { first: number | null; inserted: EditorFigure[] } {
  let first: number | null = null;
  const inserted: EditorFigure[] = [];
  for (const id of figureIds) {
    const figure = figures.find((f) => f.id === id);
    if (!figure) continue;
    const pos = insertFigureBlock(editor, figure, { focus: false });
    if (pos === null) continue;
    first ??= pos;
    inserted.push(figure);
  }
  return { first, inserted };
}

/**
 * Where the figures section ends: the position before the next level-2 heading after the first
 * section titled "Figures…" (the template's "Figures & images"), or null without one.
 */
export function figuresSectionEnd(doc: PMNode): number | null {
  let inFigures = false;
  let end: number | null = null;
  doc.forEach((node, offset) => {
    if (end !== null) return;
    if (node.type.name !== "heading" || node.attrs.level !== 2) return;
    if (inFigures) end = offset;
    else if (/^figures\b/i.test(node.textContent.trim())) inFigures = true;
  });
  return inFigures ? (end ?? comparableSize(doc)) : null;
}

/**
 * Put the selection where queued figures go: the saved cursor when it still applies, else the end
 * of the figures section, else the end of the notes.
 */
export function placeForFigures(editor: Editor, saved: SavedCursor | null) {
  const { doc } = editor.state;
  const point = insertionPoint(saved, comparableSize(doc)) ?? figuresSectionEnd(doc);
  const selection =
    point === null ? Selection.atEnd(doc) : Selection.near(doc.resolve(point), point === saved?.pos ? 1 : -1);
  editor.view.dispatch(editor.state.tr.setSelection(selection));
}

/** "Inserted Fig 2B" / "Inserted Fig 2B and Fig 3" / "Inserted 3 figures". */
export function insertedFiguresMessage(figures: Pick<EditorFigure, "label">[]): string {
  const name = (f: Pick<EditorFigure, "label">) => f.label?.trim() || "a figure";
  if (figures.length === 1) return `Inserted ${name(figures[0]!)}`;
  if (figures.length === 2 && figures.every((f) => f.label?.trim())) {
    return `Inserted ${name(figures[0]!)} and ${name(figures[1]!)}`;
  }
  return `Inserted ${figures.length} figures`;
}

/** The block with this id (`attrs.id`: headings, findings, figures, …) and its position, or null. */
export function findBlock(doc: PMNode, id: string): { pos: number; node: PMNode } | null {
  let found: { pos: number; node: PMNode } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs.id === id) {
      found = { pos, node };
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Select the block with this id: the block itself when it's an atom (a figure), else the caret at
 * the end of its text (a finding, heading). Returns its position, or null for an unknown id.
 */
export function selectBlock(editor: Editor, id: string): number | null {
  const { doc } = editor.state;
  const found = findBlock(doc, id);
  if (!found) return null;
  const { pos, node } = found;
  const selection =
    node.isAtom && NodeSelection.isSelectable(node)
      ? NodeSelection.create(doc, pos)
      : node.isTextblock
        ? TextSelection.create(doc, pos + 1 + node.content.size)
        : Selection.near(doc.resolve(pos + 1));
  editor.view.dispatch(editor.state.tr.setSelection(selection));
  return pos;
}
