import type { Editor } from "@tiptap/core";

/*
 * Move focus from a node view's field back into the document *now*. Tiptap's `focus()` command
 * waits a frame, so keys typed right after (Enter in a title, then the summary) would still land
 * in the field being left.
 */

export function focusDocument(editor: Editor, selection?: { text: number } | { node: number }) {
  if (selection && "text" in selection) {
    editor.commands.setTextSelection(Math.min(selection.text, editor.state.doc.content.size));
  } else if (selection) {
    editor.commands.setNodeSelection(selection.node);
  }
  editor.view.focus();
}
