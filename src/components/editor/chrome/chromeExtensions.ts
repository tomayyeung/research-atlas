import { Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { moveCaretBelow } from "../extensions/caret";
import { dropPoint } from "@tiptap/pm/transform";
import { BlockShortcuts } from "./blockShortcuts";
import { Chrome, chromeData } from "./chromeStorage";
import { SlashCommands } from "./SlashMenu";

/** Data type for dragging a saved highlight from the "From the paper" panel into the notes. */
export const HIGHLIGHT_DRAG_TYPE = "application/x-research-atlas-highlight";

/** Dropping a highlight card on the document inserts it as a quote from the paper at that spot. */
const HighlightDrop = Extension.create({
  name: "highlightDrop",

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        key: new PluginKey("highlightDrop"),
        props: {
          handleDrop(view, event) {
            const id = event.dataTransfer?.getData(HIGHLIGHT_DRAG_TYPE);
            const highlight = id ? chromeData(editor)?.highlights.find((h) => h.id === id) : undefined;
            if (!highlight || !view.editable) return false;
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (!at) return false;

            const { schema } = view.state;
            const quote = schema.nodes.paperQuote!.create(
              { highlightId: highlight.id, page: highlight.page, section: highlight.sectionLabel || null },
              highlight.quote ? schema.text(highlight.quote) : null,
            );
            const point = dropPoint(view.state.doc, at.pos, new Slice(Fragment.from(quote), 0, 0)) ?? at.pos;
            const tr = view.state.tr.insert(point, quote);
            // Continue in a paragraph below the quote (never in the next section's heading).
            moveCaretBelow(tr, point + quote.nodeSize);
            view.dispatch(tr.scrollIntoView());
            view.focus();
            event.preventDefault();
            return true;
          },
        },
      }),
    ];
  },
});

/** The chrome's own extensions: Mod-K, the `/` menu, block shortcuts, dropping highlights into the notes. */
export function chromeExtensions() {
  return [Chrome, SlashCommands, BlockShortcuts, HighlightDrop];
}
