import { Node, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { FootnoteView } from "../nodes/FootnoteView";
import { newId } from "./ids";
import { requestNodeEdit, takeNodeEdit } from "./pendingEdit";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    footnote: {
      /** Insert a footnote at the cursor (after the selection). Without text, its editor opens so the user can write it. */
      insertFootnote: (text?: string) => ReturnType;
    };
  }
}

export type EditorFootnote = { id: string; number: number; text: string; page: number | null; pos: number };

const footnotesKey = new PluginKey<EditorFootnote[]>("footnotes");

function collect(state: EditorState): EditorFootnote[] {
  const list: EditorFootnote[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name === "footnote") {
      list.push({
        id: node.attrs.id,
        number: list.length + 1,
        text: node.attrs.text,
        page: node.attrs.page,
        pos,
      });
    }
    return true;
  });
  return list;
}

/** Footnotes in document order with their display numbers (for markers and the list under the editor). */
export function getFootnotes(state: EditorState): EditorFootnote[] {
  return footnotesKey.getState(state) ?? collect(state);
}

export function footnoteNumber(state: EditorState, id: string): number | null {
  return getFootnotes(state).find((f) => f.id === id)?.number ?? null;
}

/** Inline footnote marker; numbered by order and listed at the end of the document. */
export const Footnote = Node.create({
  name: "footnote",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-id") },
      text: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-text") ?? "" },
      page: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const page = Number(el.getAttribute("data-page"));
          return Number.isInteger(page) && page > 0 ? page : null;
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "sup[data-type=footnote]" }];
  },

  renderHTML({ node }) {
    return [
      "sup",
      mergeAttributes({
        "data-type": "footnote",
        "data-id": node.attrs.id,
        "data-text": node.attrs.text,
        ...(node.attrs.page ? { "data-page": node.attrs.page } : {}),
      }),
      "*",
    ];
  },

  renderText() {
    return "";
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteView, { as: "span" });
  },

  addCommands() {
    return {
      insertFootnote:
        (text = "") =>
        ({ editor, state, commands }) => {
          const id = newId("fn");
          if (!text) requestNodeEdit(editor, id);
          // After the selection rather than over it: footnoting a phrase keeps the phrase.
          const inserted = commands.insertContentAt(state.selection.to, {
            type: this.name,
            attrs: { id, text, page: null },
          });
          if (!inserted) takeNodeEdit(editor, id);
          return inserted;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: footnotesKey,
        state: {
          init: (_, state) => collect(state),
          apply: (tr, value, _old, state) => (tr.docChanged ? collect(state) : value),
        },
      }),
    ];
  },
});
