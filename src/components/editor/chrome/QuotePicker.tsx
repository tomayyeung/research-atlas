"use client";

import type { Editor } from "@tiptap/core";
import clsx from "clsx";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { PageChip } from "@/components/ui/bits";
import { inputClass } from "@/components/ui/form";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/overlays";
import { useEditorData, type EditorHighlight } from "../EditorDataContext";
import { connectChrome } from "./chromeStorage";
import { filterHighlights, highlightQuote, insertHighlightQuote } from "./quotes";

/**
 * "Quote from paper" (toolbar and `/` menu): the paper's saved highlights with a filter, ↑/↓ and
 * Enter. Choosing one inserts it like Insert quote; the footer opens the PDF to highlight more.
 */
export function QuotePicker({
  onPick,
  onOpenPdf,
}: {
  onPick: (highlight: EditorHighlight) => void;
  onOpenPdf: () => void;
}) {
  const { highlights, pdf } = useEditorData();
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState({ query: "", index: 0 });
  const shown = filterHighlights(highlights, query);
  // Back to the first row whenever the filter changes.
  const active = picked.query === query && picked.index < shown.length ? picked.index : 0;
  const activeItem = shown[active];

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && shown.length) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setPicked({ query, index: (active + step + shown.length) % shown.length });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeItem) onPick(activeItem);
    }
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 border-b border-line p-3">
        <div className="flex items-baseline gap-2">
          <p className="text-title">Quote from paper</p>
          <span className="text-caption text-fg-3">
            {highlights.length === 1 ? "1 saved highlight" : `${highlights.length} saved highlights`}
          </span>
        </div>
        {highlights.length > 0 && (
          <input
            autoFocus
            role="combobox"
            aria-label="Filter highlights"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={activeItem ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            placeholder="Filter by text or section…"
            className={inputClass}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
        )}
      </div>
      {highlights.length === 0 ? (
        <p className="px-3 py-3 text-body-sm text-fg-3">
          No saved highlights yet. Open the PDF and highlight passages; they show up here, ready to quote.
        </p>
      ) : shown.length === 0 ? (
        <p className="px-3 py-3 text-body-sm text-fg-3">No highlights match “{query.trim()}”.</p>
      ) : (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Saved highlights"
          className="flex max-h-[min(340px,50vh)] flex-col overflow-y-auto py-1"
        >
          {shown.map((h, index) => (
            <li
              key={h.id}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => index !== active && setPicked({ query, index })}
              onClick={() => onPick(h)}
              className={clsx("flex cursor-pointer gap-2.5 px-3 py-2 select-none", index === active && "bg-selected")}
            >
              <span className="w-[3px] shrink-0 bg-hl-bar" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="line-clamp-3 text-body-sm text-fg">“{h.quote}”</span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <PageChip page={h.page} />
                  {h.sectionLabel && <span className="min-w-0 truncate text-caption text-fg-3">{h.sectionLabel}</span>}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2 border-t border-line bg-subtle px-3 py-2">
        {pdf ? (
          <>
            <button
              type="button"
              onClick={onOpenPdf}
              className="inline-flex items-center gap-1.5 text-body-sm text-link hover:underline"
            >
              <Icon name="highlighter" size={14} />
              Open PDF to highlight
            </button>
            <span className="flex-1" />
            {highlights.length > 0 && <span className="text-caption text-fg-3">↑↓ to choose · Enter to insert</span>}
          </>
        ) : (
          <p className="text-caption text-fg-3">
            This paper has no PDF. Attach one on the entry page to highlight more.
          </p>
        )}
      </div>
    </div>
  );
}

type Prompt = { pos: number; left: number; top: number; height: number };

/**
 * The `/` menu's (and block handle's) "Quote from paper": the picker at the caret. Opened through
 * the editor's chrome storage (`openQuotePicker`); Esc / clicking away inserts nothing.
 */
export function QuotePrompt({ editor }: { editor: Editor }) {
  const data = useEditorData();
  const [prompt, setPrompt] = useState<Prompt | null>(null);

  const open = useCallback(() => {
    // Two frames later: the command that opened it refocuses the editor in a frame (Tiptap's
    // focus()), which would otherwise take focus from the filter and close the picker.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const pos = editor.state.selection.to;
        const coords = editor.view.coordsAtPos(pos);
        setPrompt({ pos, left: coords.left, top: coords.top, height: Math.max(coords.bottom - coords.top, 14) });
      }),
    );
  }, [editor]);

  useEffect(() => {
    connectChrome(editor, { openQuotePicker: open });
    return () => {
      if (!editor.isDestroyed) connectChrome(editor, { openQuotePicker: null });
    };
  }, [editor, open]);

  const close = (highlight: EditorHighlight | null) => {
    const target = prompt;
    setPrompt(null);
    if (!target || editor.isDestroyed) return;
    editor.chain().focus().setTextSelection(Math.min(target.pos, editor.state.doc.content.size)).run();
    if (highlight) insertHighlightQuote(editor, highlightQuote(highlight));
  };

  return (
    <Popover open={prompt !== null} onOpenChange={(next) => !next && close(null)}>
      <PopoverAnchor asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed w-0"
          style={prompt ? { left: prompt.left, top: prompt.top, height: prompt.height } : { left: -9999, top: -9999 }}
        />
      </PopoverAnchor>
      {prompt && (
        <PopoverContent
          aria-label="Quote from paper"
          side="bottom"
          align="start"
          className="w-[400px] p-0"
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <QuotePicker
            onPick={(highlight) => close(highlight)}
            onOpenPdf={() => {
              setPrompt(null);
              data.openPdf();
            }}
          />
        </PopoverContent>
      )}
    </Popover>
  );
}
