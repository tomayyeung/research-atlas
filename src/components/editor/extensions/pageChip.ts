import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { MAX_PAGE, MIN_PAGE } from "@/lib/notes/limits";
import { PageChipView } from "../nodes/PageChipView";
import { posKey, requestNodeEdit, takeNodeEdit } from "./pendingEdit";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageChip: {
      /** Insert a "p. N" chip after the selection. Without a page, the chip opens for editing. */
      insertPageChip: (page?: number) => ReturnType;
    };
  }
}

/** A page number the save validator accepts (MIN_PAGE…MAX_PAGE), or null. */
export function parsePage(value: unknown): number | null {
  const text = typeof value === "number" ? null : String(value ?? "").trim();
  if (text === "") return null;
  const page = text === null ? (value as number) : Number(text);
  return Number.isInteger(page) && page >= MIN_PAGE && page <= MAX_PAGE ? page : null;
}

/** Inline "p. 4" reference into the PDF (its popover opens that page in the viewer). */
export const PageChip = Node.create({
  name: "pageChip",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      page: { default: 1, parseHTML: (el: HTMLElement) => parsePage(el.getAttribute("data-page")) ?? 1 },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-type=page-chip]" }];
  },

  renderHTML({ node }) {
    return [
      "span",
      mergeAttributes({ "data-type": "page-chip", "data-page": node.attrs.page, class: "page-chip" }),
      `p. ${node.attrs.page}`,
    ];
  },

  renderText({ node }) {
    return `p. ${node.attrs.page}`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(PageChipView, { as: "span" });
  },

  addCommands() {
    return {
      insertPageChip:
        (page) =>
        ({ editor, state, commands }) => {
          const at = state.selection.to;
          const key = posKey(at);
          if (page === undefined && key) requestNodeEdit(editor, key);
          const inserted = commands.insertContentAt(at, { type: this.name, attrs: { page: parsePage(page) ?? 1 } });
          if (!inserted) takeNodeEdit(editor, key);
          return inserted;
        },
    };
  },
});
