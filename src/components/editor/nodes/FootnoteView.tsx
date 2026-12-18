"use client";

import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { inputClass, textareaClass } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { clampText, MAX_FOOTNOTE_TEXT } from "@/lib/notes/limits";
import { footnoteNumber } from "../extensions/footnote";
import { parsePage } from "../extensions/pageChip";
import { registerPendingEdit } from "../chrome/autosaver";
import { usePendingEdit, useTokenTrigger } from "./usePendingEdit";
import { focusDocument } from "./focus";

/** Popover edits reach the document this long after the last keystroke (and at once on close). */
const LIVE_DELAY_MS = 250;

/**
 * Inline footnote marker: a superscript number (by order in the document). Clicking it — or
 * selecting it and pressing Enter — opens a popover to edit the text and optional page.
 *
 * What's typed in the popover goes into the node's attributes as you type (debounced), so
 * autosave, Mod-S and the unload warning see it; one popover session is one undo step.
 */
export function FootnoteView({ node, editor, getPos, deleteNode }: ReactNodeViewProps) {
  const id: string = node.attrs.id;
  const number = useEditorState({ editor, selector: ({ editor }) => footnoteNumber(editor.state, id) });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string>(node.attrs.text);
  const [page, setPage] = useState(node.attrs.page ? String(node.attrs.page) : "");
  /** The popover's latest values, its text when it opened, and whether its edits are in the undo history yet. */
  const session = useRef({ text, page, openedText: text, recorded: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (useTokenTrigger(usePendingEdit(editor, id))) {
    setText(node.attrs.text);
    setPage(node.attrs.page ? String(node.attrs.page) : "");
    setOpen(true);
  }
  const fieldId = useId();

  /** Write the popover's values into the node now (no-op if they're already there). */
  const apply = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const pos = getPos();
    if (pos === undefined || editor.isDestroyed) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current || current.type.name !== "footnote" || current.attrs.id !== id) return;
    const nextText = clampText(session.current.text, MAX_FOOTNOTE_TEXT);
    const nextPage = parsePage(session.current.page);
    if (nextText === current.attrs.text && nextPage === current.attrs.page) return;
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, text: nextText, page: nextPage });
    // Later updates of the same popover session fold into the first one's undo step.
    if (session.current.recorded) tr.setMeta("addToHistory", false);
    session.current.recorded = true;
    editor.view.dispatch(tr);
  };
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  // While the popover is open, anything about to read the document (unload, hide, save) commits first.
  useEffect(() => {
    if (!open) return;
    return registerPendingEdit(() => applyRef.current());
  }, [open]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const edit = (patch: { text?: string; page?: string }) => {
    if (patch.text !== undefined) setText(patch.text);
    if (patch.page !== undefined) setPage(patch.page);
    session.current = { ...session.current, ...patch };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => applyRef.current(), LIVE_DELAY_MS);
  };

  const reset = () => {
    const nextText: string = node.attrs.text;
    const nextPage = node.attrs.page ? String(node.attrs.page) : "";
    setText(nextText);
    setPage(nextPage);
    session.current = { text: nextText, page: nextPage, openedText: nextText, recorded: false };
  };

  const commit = () => {
    apply();
    // An empty footnote is never useful: closing it unwritten removes it (undo brings it back).
    if (!session.current.text.trim() && !session.current.openedText) deleteNode();
    // The next popover session starts from what this one left.
    session.current = { ...session.current, openedText: session.current.text, recorded: false };
  };

  const openChange = (next: boolean) => {
    if (next) reset();
    else commit();
    setOpen(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    openChange(false);
  };

  const caretAfter = () => {
    const pos = getPos();
    focusDocument(editor, pos === undefined ? undefined : { text: pos + node.nodeSize });
  };

  return (
    <NodeViewWrapper as="span" className="footnote-marker">
      <Popover open={open} onOpenChange={openChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-node-edit=""
            aria-label={`Footnote ${number ?? ""}${node.attrs.text ? `: ${node.attrs.text}` : " (empty)"}. Edit`}
            title={node.attrs.text || "Empty footnote"}
            className="align-super font-sans text-[0.7em] leading-none text-link hover:underline"
          >
            {number ?? "•"}
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={`Edit footnote ${number ?? ""}`.trim()}
          className="w-[300px] p-3"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            caretAfter();
          }}
        >
          <form onSubmit={submit} className="flex flex-col gap-2 font-sans">
            <label htmlFor={`${fieldId}-text`} className="text-label text-fg-2">
              Footnote {number}
            </label>
            <textarea
              id={`${fieldId}-text`}
              className={textareaClass}
              rows={3}
              value={text}
              maxLength={MAX_FOOTNOTE_TEXT}
              placeholder="Write the footnote…"
              onChange={(e) => edit({ text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
              }}
            />
            <label htmlFor={`${fieldId}-page`} className="text-label text-fg-2">
              Page in the PDF <span className="font-normal text-fg-3">(optional)</span>
            </label>
            <input
              id={`${fieldId}-page`}
              className={inputClass}
              inputMode="numeric"
              autoComplete="off"
              placeholder="e.g. 4"
              value={page}
              onChange={(e) => edit({ page: e.target.value })}
            />
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                className="px-1.5! text-error!"
                onClick={() => {
                  if (timer.current) clearTimeout(timer.current);
                  timer.current = null;
                  setOpen(false);
                  deleteNode();
                  focusDocument(editor);
                }}
              >
                Delete footnote
              </Button>
              <span className="flex-1" />
              <Button type="submit" variant="primary">
                Done
              </Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
    </NodeViewWrapper>
  );
}
