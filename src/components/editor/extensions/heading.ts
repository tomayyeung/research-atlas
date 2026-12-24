import { textblockTypeInputRule } from "@tiptap/core";
import { kitNode } from "./starterKit";

/**
 * Doc H2 / H3. Level-2 headings are sections: they carry a stable `id` (outline, scroll-spy,
 * reordering; rendered as the DOM id), which isn't copied when a heading is split.
 */
export const NotesHeading = kitNode("heading")
  .extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        level: { default: 2, rendered: false },
        id: {
          default: null,
          keepOnSplit: false,
          parseHTML: (element: HTMLElement) => element.getAttribute("id"),
          renderHTML: (attrs: { id?: string | null }) => (attrs.id ? { id: attrs.id } : {}),
        },
      };
    },
    addInputRules() {
      // "## " and "### " come with the kit; "# " also starts a section, as # does in the Markdown view.
      return [
        ...(this.parent?.() ?? []),
        textblockTypeInputRule({ find: /^#\s$/, type: this.type, getAttributes: { level: 2 } }),
      ];
    },
  })
  .configure({ levels: [2, 3] });
