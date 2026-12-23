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
      /**
       * Link a figure (a `figures` row id) to the finding with `findingId` and unlink it from
       * every other finding, or with null unlink it from all: a figure belongs to one finding at
       * most (`figures.finding_id`). One transaction, so one undo step.
       */
      setFigureFinding: (figureId: string, findingId: string | null) => ReturnType;
      /** Link a figure to the finding with `findingId` (see `setFigureFinding`), or unlink it if it is linked there. */
      toggleFindingFigure: (findingId: string, figureId: string) => ReturnType;
    };
  }
}

/** Finding nodes with their positions, in document order. */
function findingNodes(doc: PMNode): { node: PMNode; pos: number }[] {
  const found: { node: PMNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "finding") found.push({ node, pos });
    // Findings are blocks: no need to look inside paragraphs, headings or findings.
    return !node.isTextblock;
  });
  return found;
}

/** Findings in document order. */
export function listFindings(doc: PMNode): FindingAttrs[] {
  return findingNodes(doc).map(({ node }) => node.attrs as FindingAttrs);
}

/**
 * The finding a figure is linked to: the first one (in document order) that lists it, as
 * save_note decides. Older documents may list a figure under several findings.
 */
export function findingOfFigure<T extends Pick<FindingAttrs, "figureIds">>(
  findings: readonly T[],
  figureId: string,
): T | null {
  return findings.find((finding) => finding.figureIds.includes(figureId)) ?? null;
}

/**
 * The figures of finding `findingId` that are linked to it, i.e. not to an earlier finding too,
 * each once (a hand-edited Markdown view can list one twice).
 */
export function linkedFigureIds(doc: PMNode, findingId: string): string[] {
  const findings = listFindings(doc);
  const own = findings.find((finding) => finding.id === findingId);
  if (!own) return [];
  return [...new Set(own.figureIds)].filter((figureId) => findingOfFigure(findings, figureId) === own);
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
  return findingNodes(doc).find(({ node }) => node.attrs.id === id) ?? null;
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

      setFigureFinding:
        (figureId, findingId) =>
        ({ tr, dispatch }) => {
          const findings = findingNodes(tr.doc);
          if (findingId !== null && !findings.some(({ node }) => node.attrs.id === findingId)) return false;
          if (!dispatch) return true;
          // Attribute changes don't move positions, so every finding can be updated in place.
          for (const { node, pos } of findings) {
            const ids: string[] = node.attrs.figureIds;
            const next =
              node.attrs.id === findingId
                ? ids.includes(figureId)
                  ? ids
                  : [...ids, figureId]
                : ids.filter((id) => id !== figureId);
            if (next.length !== ids.length) tr.setNodeAttribute(pos, "figureIds", next);
          }
          return true;
        },

      toggleFindingFigure:
        (findingId, figureId) =>
        ({ tr, commands }) => {
          const linked = findingOfFigure(listFindings(tr.doc), figureId)?.id === findingId;
          return commands.setFigureFinding(figureId, linked ? null : findingId);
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
