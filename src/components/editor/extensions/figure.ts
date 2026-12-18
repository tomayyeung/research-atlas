import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { ReactNodeViewRenderer } from "@tiptap/react";
import type { FigureNode, FigureWidth } from "@/lib/notes/schema";
import { FigureView } from "../nodes/FigureView";
import { moveCaretBelow } from "./caret";
import { newId } from "./ids";
import { parsePage } from "./pageChip";
import { requestNodeEdit, takeNodeEdit } from "./pendingEdit";

export type FigureAttrs = FigureNode["attrs"];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    figure: {
      /** Insert a figure block (caret goes below it). Without a `figureId` it shows the upload / pick picker. */
      insertFigure: (attrs?: Partial<Omit<FigureAttrs, "id">>) => ReturnType;
      /** Update the figure node at `pos` (caption, page, width, figureId). */
      setFigureAttrs: (pos: number, attrs: Partial<Omit<FigureAttrs, "id">>) => ReturnType;
    };
  }
}

function findFigureEnd(doc: PMNode, id: string): number | null {
  const ends: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "figure" && node.attrs.id === id) ends.push(pos + node.nodeSize);
    return ends.length === 0;
  });
  return ends[0] ?? null;
}

const WIDTHS: FigureWidth[] = ["full", "wide", "half"];

export const isFigureWidth = (value: unknown): value is FigureWidth => WIDTHS.includes(value as FigureWidth);

/** An image from the paper's Figures, with caption, page and width (brief §6.6 "Image"). */
export const Figure = Node.create({
  name: "figure",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-id") },
      figureId: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-figure-id") },
      caption: {
        default: "",
        parseHTML: (el: HTMLElement) => el.querySelector("figcaption")?.textContent ?? "",
      },
      page: { default: null, parseHTML: (el: HTMLElement) => parsePage(el.getAttribute("data-page")) },
      width: {
        default: "full",
        parseHTML: (el: HTMLElement) => {
          const width = el.getAttribute("data-width");
          return isFigureWidth(width) ? width : "full";
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "figure[data-type=figure]" }];
  },

  renderHTML({ node }) {
    const { id, figureId, caption, page, width } = node.attrs as FigureAttrs;
    return [
      "figure",
      mergeAttributes({
        "data-type": "figure",
        "data-id": id,
        "data-width": width,
        ...(figureId ? { "data-figure-id": figureId } : {}),
        ...(page ? { "data-page": page } : {}),
      }),
      ["figcaption", {}, caption],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FigureView);
  },

  addCommands() {
    return {
      insertFigure:
        (attrs = {}) =>
        ({ editor, chain }) => {
          const id = newId("fig");
          requestNodeEdit(editor, id);
          const inserted = chain()
            .insertContent({
              type: this.name,
              attrs: { figureId: null, caption: "", page: null, width: "full", ...attrs, id },
            })
            .command(({ tr }) => {
              const end = findFigureEnd(tr.doc, id);
              if (end !== null) moveCaretBelow(tr, end);
              return true;
            })
            .run();
          if (!inserted) takeNodeEdit(editor, id);
          return inserted;
        },

      setFigureAttrs:
        (pos, attrs) =>
        ({ tr, state, dispatch }) => {
          const node = state.doc.nodeAt(pos);
          if (node?.type.name !== this.name) return false;
          if (dispatch) {
            for (const [key, value] of Object.entries(attrs)) {
              if (key !== "id" && value !== undefined) tr.setNodeAttribute(pos, key, value);
            }
          }
          return true;
        },
    };
  },
});
