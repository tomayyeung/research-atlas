import { Extension } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";

/** Items that move inside their list; anything else moves as a whole top-level block. */
const LIST_ITEMS = new Set(["listItem", "taskItem"]);

/** Keys of the block moves (Tiptap notation; also listed in the shortcuts help). */
export const MOVE_BLOCK_SHORTCUTS = { up: "Alt-Shift-ArrowUp", down: "Alt-Shift-ArrowDown" } as const;

/** Keys of the table actions (Tiptap notation; also listed in the shortcuts help and the table menus). */
export const TABLE_SHORTCUTS = {
  rowAbove: "Mod-Alt-ArrowUp",
  rowBelow: "Mod-Alt-ArrowDown",
  // Not Mod-Alt-←/→: browsers use those to switch tabs.
  columnLeft: "Mod-Alt-Shift-ArrowLeft",
  columnRight: "Mod-Alt-Shift-ArrowRight",
  deleteRow: "Mod-Alt-Backspace",
  deleteColumn: "Mod-Alt-Shift-Backspace",
} as const;

/**
 * Swap the block holding the selection with its previous (`dir` -1) or next (+1) sibling: the
 * list item the caret is in, else the top-level block (a selected figure, a paragraph, a
 * heading…). The selection moves with the block. Returns null when there is nothing to swap.
 */
export function moveBlockTransaction(state: EditorState, dir: -1 | 1): Transaction | null {
  const { selection } = state;
  const { $from } = selection;
  let start: number;
  let node;
  let parent;
  let index: number;
  if (selection instanceof NodeSelection && $from.depth === 0) {
    start = selection.from;
    node = selection.node;
    parent = state.doc;
    index = $from.index(0);
  } else {
    if ($from.depth < 1) return null;
    let depth = 1;
    for (let d = $from.depth; d >= 1; d--) {
      if (LIST_ITEMS.has($from.node(d).type.name)) {
        depth = d;
        break;
      }
    }
    start = $from.before(depth);
    node = $from.node(depth);
    parent = $from.node(depth - 1);
    index = $from.index(depth - 1);
  }
  const siblingIndex = index + dir;
  if (siblingIndex < 0 || siblingIndex >= parent.childCount) return null;
  const sibling = parent.child(siblingIndex);

  const from = dir < 0 ? start - sibling.nodeSize : start;
  const to = dir < 0 ? start + node.nodeSize : start + node.nodeSize + sibling.nodeSize;
  const tr = state.tr.replaceWith(from, to, Fragment.fromArray(dir < 0 ? [node, sibling] : [sibling, node]));
  const newStart = dir < 0 ? from : from + sibling.nodeSize;

  const end = start + node.nodeSize;
  if (selection instanceof NodeSelection && selection.from === start) {
    tr.setSelection(NodeSelection.create(tr.doc, newStart));
  } else if (selection.from >= start && selection.to <= end) {
    const shift = newStart - start;
    tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  } else {
    tr.setSelection(Selection.near(tr.doc.resolve(newStart + 1)));
  }
  return tr.scrollIntoView();
}

/**
 * Keyboard-only block actions: move the current block up / down (Alt+Shift+↑/↓; the outline moves
 * whole sections), and the table's row / column actions while the caret is in a table.
 */
export const BlockKeys = Extension.create({
  name: "blockKeys",

  addKeyboardShortcuts() {
    const move = (dir: -1 | 1) => () => {
      const tr = moveBlockTransaction(this.editor.state, dir);
      if (!tr) return false;
      this.editor.view.dispatch(tr);
      return true;
    };
    const inTable = () => this.editor.isActive("table");
    return {
      [MOVE_BLOCK_SHORTCUTS.up]: move(-1),
      [MOVE_BLOCK_SHORTCUTS.down]: move(1),
      [TABLE_SHORTCUTS.rowAbove]: () => inTable() && this.editor.commands.addRowBefore(),
      [TABLE_SHORTCUTS.rowBelow]: () => inTable() && this.editor.commands.addRowAfter(),
      [TABLE_SHORTCUTS.columnLeft]: () => inTable() && this.editor.commands.addColumnBefore(),
      [TABLE_SHORTCUTS.columnRight]: () => inTable() && this.editor.commands.addColumnAfter(),
      [TABLE_SHORTCUTS.deleteRow]: () => inTable() && this.editor.commands.deleteRow(),
      [TABLE_SHORTCUTS.deleteColumn]: () => inTable() && this.editor.commands.deleteColumn(),
    };
  },
});
