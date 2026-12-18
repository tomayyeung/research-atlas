import { textblockTypeInputRule } from "@tiptap/core";
import type { AutoSection } from "@/lib/notes/schema";
import { kitNode } from "./starterKit";

const AUTO_SECTIONS: AutoSection[] = ["paper_details", "tags"];

/**
 * Doc H2 / H3. Level-2 headings are sections: they carry a stable `id` (outline, scroll-spy,
 * reordering; rendered as the DOM id) and an optional `auto` marker for template sections that
 * are generated from structured fields. Neither is copied when a heading is split.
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
        auto: {
          default: null,
          keepOnSplit: false,
          parseHTML: (element: HTMLElement) => {
            const auto = element.getAttribute("data-auto");
            return AUTO_SECTIONS.includes(auto as AutoSection) ? auto : null;
          },
          renderHTML: (attrs: { auto?: string | null }) => (attrs.auto ? { "data-auto": attrs.auto } : {}),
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
