"use client";

import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeViewContent, NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import clsx from "clsx";
import { useEffect, useRef } from "react";
import { figureName } from "@/components/notes/figureName";
import { clampText, MAX_FINDING_TITLE } from "@/lib/notes/limits";
import { Icon } from "@/components/icons/Icon";
import { useEditorData } from "../EditorDataContext";
import { linkedFigureIds, type FindingAttrs } from "../extensions/finding";
import { useDraft } from "./useDraft";
import { usePendingEdit } from "./usePendingEdit";
import { focusDocument } from "./focus";

/**
 * Finding block: auto label chip (F1…Fn), an editable title field, the summary (inline content)
 * and chips for the figures linked to it (linking happens from a figure's "Link to finding"). A
 * figure belongs to one finding at most: one an earlier finding also lists (older documents) is
 * shown there only, and unlinking a chip unlinks the figure from every finding.
 */
export function FindingView({ node, editor, getPos, updateAttributes }: ReactNodeViewProps) {
  const attrs = node.attrs as FindingAttrs;
  const { figures } = useEditorData();
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const focusToken = usePendingEdit(editor, attrs.id);
  const [title, setTitle] = useDraft(attrs.title, (next) =>
    updateAttributes({ title: clampText(next, MAX_FINDING_TITLE) }),
  );
  const empty = node.content.size === 0;
  // From the whole document, not just this node: another finding's links decide which are ours.
  const figureIds = useEditorState({
    editor,
    selector: ({ editor }) =>
      attrs.id && attrs.figureIds.length > 0 ? linkedFigureIds(editor.state.doc, attrs.id) : attrs.figureIds,
  });

  useEffect(() => {
    if (focusToken) titleRef.current?.focus();
  }, [focusToken]);

  const focusSummary = () => {
    const pos = getPos();
    if (pos !== undefined) focusDocument(editor, { text: pos + 1 });
  };

  // Unlabelled figures go by their caption (as typed in this document) or "Figure N" (their
  // place among the paper's figures), so every chip and unlink button is distinguishable.
  const captions = linkedCaptions(editor.state.doc, figureIds);
  const linked = figureIds.map((id, k) => {
    const index = figures.findIndex((f) => f.id === id);
    const record = figures[index];
    return {
      id,
      label: figureName(record?.label, captions.get(id) ?? record?.caption, index >= 0 ? index + 1 : k + 1),
    };
  });

  // Unlinking removes the chip that had focus: move to the next chip (or the previous one, or
  // the title when none is left) instead of dropping focus to the page.
  const unlink = (figureId: string, index: number) => {
    editor.commands.setFigureFinding(figureId, null);
    requestAnimationFrame(() => {
      const buttons = bodyRef.current?.querySelectorAll<HTMLButtonElement>("button[data-unlink-figure]") ?? [];
      const next = buttons[index] ?? buttons[index - 1];
      (next ?? titleRef.current)?.focus();
    });
  };

  return (
    <NodeViewWrapper className="finding flex gap-2.5" data-finding-id={attrs.id}>
      <span
        contentEditable={false}
        className="mt-[3px] inline-flex h-4 shrink-0 items-center border border-line-strong bg-subtle px-1 font-mono text-mono-sm text-fg-2 select-none"
        title="Finding labels are numbered automatically"
      >
        {attrs.label || "F"}
      </span>
      <div ref={bodyRef} className="flex min-w-0 flex-1 flex-col">
        <div contentEditable={false}>
          <input
            ref={titleRef}
            data-finding-title=""
            value={title}
            maxLength={MAX_FINDING_TITLE}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape" || (e.key === "Tab" && !e.shiftKey)) {
                e.preventDefault();
                focusSummary();
              }
            }}
            placeholder="Finding title"
            aria-label={`${attrs.label || "Finding"} title`}
            className="w-full min-w-0 bg-transparent font-semibold text-fg outline-none placeholder:font-normal placeholder:text-fg-3"
          />
        </div>
        <NodeViewContent
          className={clsx("finding-summary", empty && "is-empty")}
          data-placeholder="Summarise the finding…"
        />
        {linked.length > 0 && (
          <div contentEditable={false} className="mt-1 flex flex-wrap items-center gap-1 font-sans">
            {linked.map((figure, index) => (
              <span
                key={figure.id}
                className="inline-flex items-center gap-1 border border-line bg-subtle py-px pr-0.5 pl-1.5 text-caption text-link"
              >
                <Icon name="image" size={11} />
                {figure.label}
                <button
                  type="button"
                  data-unlink-figure=""
                  aria-label={`Unlink ${figure.label} from ${attrs.label || "this finding"}`}
                  title="Unlink figure"
                  className="inline-flex size-4 items-center justify-center text-fg-3 hover:bg-selected hover:text-fg"
                  onClick={() => unlink(figure.id, index)}
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

/** Caption of each of `ids` where its figure first appears in the document. */
function linkedCaptions(doc: PMNode, ids: readonly string[]): Map<string, string> {
  const captions = new Map<string, string>();
  if (ids.length === 0) return captions;
  const wanted = new Set(ids);
  doc.descendants((node) => {
    if (captions.size === wanted.size) return false;
    if (node.type.name !== "figure") return true;
    const id = node.attrs.figureId as string | null;
    const caption = String(node.attrs.caption ?? "");
    if (id && wanted.has(id) && !captions.has(id) && caption.trim()) captions.set(id, caption);
    return false;
  });
  return captions;
}
