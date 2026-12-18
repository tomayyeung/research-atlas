import { Extension } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";

/**
 * Keyboard access to atom node views (figure, footnote, page chip): when one is selected (arrow
 * keys / Shift+arrow), Enter opens its editor — the element marked `data-node-edit` in the view
 * is clicked (buttons) or focused (fields). Also tags the editable root for styling and a11y.
 */
export const NodeViewKeys = Extension.create({
  name: "nodeViewKeys",
  priority: 1000,

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        if (!(selection instanceof NodeSelection) || !selection.node.isAtom) return false;
        const dom = editor.view.nodeDOM(selection.from);
        const target = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>("[data-node-edit]") : null;
        if (!target) return false;
        if (target instanceof HTMLButtonElement) target.click();
        else target.focus();
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("notesEditorAttributes"),
        props: { attributes: { class: "notes-doc notes-editor", "aria-label": "Notes" } },
      }),
    ];
  },
});
