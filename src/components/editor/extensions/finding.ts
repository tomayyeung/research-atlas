import { Node, mergeAttributes, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import type { FindingNode } from "@/lib/notes/schema";
import { FindingView } from "../nodes/FindingView";
import { ensureParagraphAfter } from "./caret";
import { newId } from "./ids";
import { requestNodeEdit, takeNodeEdit } from "./pendingEdit";

export type FindingAttrs = FindingNode["attrs"];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    finding: {
      /** Insert a top-level finding (labelled automatically) and focus its title. */
      insertFinding: () => ReturnType;
      /** Link or unlink a figure (a `figures` row id) to the finding with `findingId`. */
      toggleFindingFigure: (findingId: string, figureId: string) => ReturnType;
    };
  }
}

/** Findings in document order. */
export function listFindings(doc: PMNode): FindingAttrs[] {
  const findings: FindingAttrs[] = [];
  doc.descendants((node) => {
    if (node.type.name === "finding") findings.push(node.attrs as FindingAttrs);
    return node.type.name !== "finding";
  });
  return findings;
}

/**
 * Backspace at the start of a finding's summary must not join the finding into the block before
 * it (that drops its title and figure links): an untitled, unlinked finding turns into a
 * paragraph; otherwise the whole finding is selected, so a second Backspace is a deliberate
 * (undoable) delete. Returns whether it handled the key.
 */
export function findingBackspace(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection;
  if (!empty || $from.parent.type.name !== "finding" || $from.parentOffset !== 0) return false;
  if (!hasFindingData($from.parent)) return editor.commands.setNode("paragraph");
  return editor.commands.setNodeSelection($from.before());
}

/** Delete at the end of the block just before a titled / linked finding selects that finding. */
export function findingDelete(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection;
  if (!empty || !$from.parent.isTextblock || $from.depth < 1) return false;
  if ($from.parentOffset !== $from.parent.content.size) return false;
  const after = $from.after();
  const next = editor.state.doc.resolve(after).nodeAfter;
  if (next?.type.name !== "finding" || !hasFindingData(next)) return false;
  return editor.commands.setNodeSelection(after);
}

/** A finding whose title or figure links would be lost if it were merged into another block. */
function hasFindingData(node: PMNode): boolean {
  return Boolean(String(node.attrs.title ?? "").trim()) || (node.attrs.figureIds as string[]).length > 0;
}

function findFinding(doc: PMNode, id: string): { node: PMNode; pos: number } | null {
  const found: { node: PMNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (found.length) return false;
    if (node.type.name === "finding" && node.attrs.id === id) found.push({ node, pos });
    return node.type.name !== "finding";
  });
  return found[0] ?? null;
}

function parseFigureIds(value: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * A "Key findings" entry: auto label (F1…Fn, kept sequential by the integrity plugin), a title
 * (attribute, edited in the node view) and an inline summary. Extracted to `findings` on save.
 */
export const Finding = Node.create({
  name: "finding",
  group: "block",
  content: "inline*",
  defining: true,

  addAttributes() {
    return {
      id: { default: null, keepOnSplit: false, parseHTML: (el: HTMLElement) => el.getAttribute("data-id") },
      label: { default: "", keepOnSplit: false, parseHTML: (el: HTMLElement) => el.getAttribute("data-label") ?? "" },
      title: { default: "", keepOnSplit: false, parseHTML: (el: HTMLElement) => el.getAttribute("data-title") ?? "" },
      figureIds: {
        default: [],
        keepOnSplit: false,
        parseHTML: (el: HTMLElement) => parseFigureIds(el.getAttribute("data-figure-ids")),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-type=finding]" }];
  },

  renderHTML({ node }) {
    const { id, label, title, figureIds } = node.attrs as FindingAttrs;
    return [
      "div",
      mergeAttributes({
        "data-type": "finding",
        "data-id": id,
        "data-label": label,
        "data-title": title,
        "data-figure-ids": JSON.stringify(figureIds),
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FindingView);
  },

  addCommands() {
    return {
      insertFinding:
        () =>
        ({ editor, state, commands, tr }) => {
          const id = newId("fnd");
          const finding = { type: this.name, attrs: { id, label: "", title: "", figureIds: [] } };
          requestNodeEdit(editor, id);
          // Findings are top-level blocks (only those are extracted on save): from inside a list,
          // quote or table, the finding goes after that whole block.
          const { $from } = state.selection;
          const inserted =
            $from.depth > 1 ? commands.insertContentAt($from.after(1), finding) : commands.insertContent(finding);
          if (!inserted) {
            takeNodeEdit(editor, id);
            return false;
          }
          // Keep a paragraph after it, so leaving the finding never lands in the next heading.
          const found = findFinding(tr.doc, id);
          if (found) ensureParagraphAfter(tr, found.pos + found.node.nodeSize);
          return true;
        },

      toggleFindingFigure:
        (findingId, figureId) =>
        ({ tr, dispatch }) => {
          const found = findFinding(tr.doc, findingId);
          if (!found) return false;
          const ids: string[] = found.node.attrs.figureIds;
          const next = ids.includes(figureId) ? ids.filter((id) => id !== figureId) : [...ids, figureId];
          if (dispatch) tr.setNodeAttribute(found.pos, "figureIds", next);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      // Like a list: Enter at the end starts the next finding, Enter on an empty one leaves.
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const { $from, empty } = selection;
        if (!empty || $from.parent.type.name !== this.name) return false;
        if ($from.parent.content.size === 0) return editor.commands.setNode("paragraph");
        if ($from.parentOffset < $from.parent.content.size) return false;
        const after = $from.after();
        return editor
          .chain()
          .command(({ tr }) => {
            tr.insert(after, this.type.create({ id: newId("fnd") }));
            tr.setSelection(TextSelection.create(tr.doc, after + 1));
            return true;
          })
          .scrollIntoView()
          .run();
      },
      // See findingBackspace / findingDelete: a finding is never merged into another block.
      Backspace: ({ editor }) => findingBackspace(editor),
      Delete: ({ editor }) => findingDelete(editor),
      // Shift-Tab in the summary moves to the finding's title field.
      "Shift-Tab": ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const dom = editor.view.nodeDOM($from.before());
        const title =
          dom instanceof HTMLElement ? dom.querySelector<HTMLInputElement>("input[data-finding-title]") : null;
        title?.focus();
        return Boolean(title);
      },
    };
  },
});
