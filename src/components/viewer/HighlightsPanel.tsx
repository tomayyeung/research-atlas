"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/overlays";
import type { HighlightInfo } from "@/lib/data/papers";
import { MAX_HIGHLIGHT_NOTE } from "@/lib/pdf/rects";

type Sort = "page" | "newest";

const linkButton =
  "text-body-sm whitespace-nowrap text-link hover:underline disabled:cursor-not-allowed disabled:text-fg-3 disabled:no-underline";

function NoteForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (note: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.setSelectionRange(initial.length, initial.length);
  }, [initial]);

  const save = async () => {
    setSaving(true);
    const ok = await onSave(value);
    setSaving(false);
    if (ok) onCancel();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={ref}
        value={value}
        maxLength={MAX_HIGHLIGHT_NOTE}
        rows={3}
        aria-label="Note on this highlight"
        placeholder="Why this passage matters…"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        className="w-full resize-y border border-line-strong bg-surface px-2 py-1.5 text-body-sm text-fg outline-none placeholder:text-fg-3 focus:border-neutral-strong"
      />
      <div className="flex items-center justify-end gap-2">
        <Button onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button variant="primary" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save note"}
        </Button>
      </div>
    </div>
  );
}

function Card({
  highlight,
  active,
  isNew,
  editing,
  onGo,
  onInsert,
  onDelete,
  onEditNote,
  onSaveNote,
  onCancelNote,
}: {
  highlight: HighlightInfo;
  active: boolean;
  isNew: boolean;
  editing: boolean;
  onGo: () => void;
  onInsert: () => void;
  onDelete: () => void;
  onEditNote: () => void;
  onSaveNote: (note: string) => Promise<boolean>;
  onCancelNote: () => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active || editing) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active, editing]);

  return (
    <li
      ref={ref}
      data-highlight-id={highlight.id}
      aria-current={active ? "true" : undefined}
      className={clsx("flex border bg-surface", active ? "border-neutral-strong" : "border-line")}
    >
      <span className="w-[3px] shrink-0 bg-hl-bar" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5 py-2">
        <button
          type="button"
          onClick={onGo}
          title="Show in the PDF"
          className="text-left text-body-sm text-fg outline-none hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sel-line"
        >
          “{highlight.quote}”
        </button>
        {editing ? (
          <NoteForm initial={highlight.note} onSave={onSaveNote} onCancel={onCancelNote} />
        ) : highlight.note ? (
          <button
            type="button"
            onClick={onEditNote}
            title="Edit note"
            className="flex items-start gap-1.5 text-left text-caption text-fg-2 hover:text-fg"
          >
            <Icon name="message" size={12} className="mt-px shrink-0 text-fg-3" />
            <span className="whitespace-pre-wrap">{highlight.note}</span>
          </button>
        ) : null}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onGo}
            title={`Go to page ${highlight.page}`}
            className="inline-flex shrink-0 items-center gap-[3px] border border-line-strong bg-subtle py-px pr-[5px] pl-1 font-mono text-mono-sm text-link hover:underline"
          >
            <Icon name="file" size={11} />
            p. {highlight.page}
          </button>
          <span className="min-w-0 truncate text-caption text-fg-3">{isNew ? "New" : highlight.sectionLabel}</span>
          <span className="flex-1" />
          {!editing && !highlight.note && (
            <button
              type="button"
              onClick={onEditNote}
              aria-label="Add a note"
              title="Add a note"
              className="inline-flex size-5 shrink-0 items-center justify-center text-fg-3 hover:bg-subtle hover:text-fg"
            >
              <Icon name="message" size={12} />
            </button>
          )}
          <button type="button" className={linkButton} onClick={onInsert}>
            Insert into notes
          </button>
          <button type="button" className={linkButton} onClick={onDelete}>
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}

/** Right panel (design 73:3094): the paper's highlights grouped by page, sortable. */
export function HighlightsPanel({
  paperId,
  highlights,
  activeId,
  newIds,
  editingNoteId,
  undo,
  onGo,
  onInsert,
  onDelete,
  onEditNote,
  onSaveNote,
  onCancelNote,
}: {
  paperId: string;
  highlights: HighlightInfo[];
  activeId: string | null;
  newIds: Set<string>;
  editingNoteId: string | null;
  /** A just-deleted highlight that can be restored. */
  undo: { label: string; onUndo: () => void } | null;
  onGo: (h: HighlightInfo) => void;
  onInsert: (h: HighlightInfo) => void;
  onDelete: (h: HighlightInfo) => void;
  onEditNote: (h: HighlightInfo) => void;
  onSaveNote: (h: HighlightInfo, note: string) => Promise<boolean>;
  onCancelNote: () => void;
}) {
  const [sort, setSort] = useState<Sort>("page");
  const sorted = [...highlights].sort((a, b) =>
    sort === "newest"
      ? b.createdAt.localeCompare(a.createdAt)
      : a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0) || a.createdAt.localeCompare(b.createdAt),
  );

  const card = (h: HighlightInfo) => (
    <Card
      key={h.id}
      highlight={h}
      active={h.id === activeId}
      isNew={newIds.has(h.id)}
      editing={h.id === editingNoteId}
      onGo={() => onGo(h)}
      onInsert={() => onInsert(h)}
      onDelete={() => onDelete(h)}
      onEditNote={() => onEditNote(h)}
      onSaveNote={(note) => onSaveNote(h, note)}
      onCancelNote={onCancelNote}
    />
  );

  const groups: { page: number; items: HighlightInfo[] }[] = [];
  if (sort === "page") {
    for (const h of sorted) {
      const last = groups[groups.length - 1];
      if (last && last.page === h.page) last.items.push(h);
      else groups.push({ page: h.page, items: [h] });
    }
  }

  return (
    <aside aria-label="Highlights" className="flex w-[340px] shrink-0 flex-col border-l border-line bg-surface">
      <div className="flex flex-col gap-0.5 border-b border-line px-4 pt-3 pb-2.5">
        <div className="flex items-center gap-1.5">
          <h2 className="text-heading">Highlights</h2>
          <span className="text-body-sm text-fg-3">({highlights.length})</span>
          <span className="flex-1" />
          <Menu>
            <MenuTrigger className="inline-flex items-center gap-0.5 text-body-sm text-fg-2 hover:text-fg">
              Sort: {sort === "page" ? "by page" : "newest first"}
              <Icon name="chevron-down" size={12} />
            </MenuTrigger>
            <MenuContent align="end" className="w-[160px] py-1">
              <MenuRadioGroup value={sort} onValueChange={(value) => setSort(value as Sort)}>
                <MenuRadioItem value="page" title="By page" />
                <MenuRadioItem value="newest" title="Newest first" />
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        </div>
        <p className="text-caption text-fg-3">
          Saved to this paper. Insert them from the “From the paper” panel in the notes editor.
        </p>
      </div>

      {undo && (
        <div role="status" className="flex items-center gap-2 border-b border-line bg-subtle px-4 py-2">
          <span className="min-w-0 flex-1 truncate text-caption text-fg-2">{undo.label}</span>
          <button type="button" className={linkButton} onClick={undo.onUndo}>
            Undo
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-3">
        {highlights.length === 0 ? (
          <p className="text-caption text-fg-3">
            No highlights yet. Select text in the PDF to highlight it; highlights show up here and in the notes editor.
          </p>
        ) : sort === "page" ? (
          groups.map((g) => (
            <section key={g.page} aria-label={`Page ${g.page}`} className="flex flex-col gap-2">
              <h3 className="text-overline text-fg-3 uppercase">Page {g.page}</h3>
              <ul className="flex flex-col gap-2">{g.items.map(card)}</ul>
            </section>
          ))
        ) : (
          <ul className="flex flex-col gap-2">{sorted.map(card)}</ul>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-line bg-subtle px-4 py-2.5">
        <p className="text-caption text-fg-3">Captured figures go to the Figures page.</p>
        <span className="flex-1" />
        <Link href={`/figures?paper=${paperId}`} className="text-body-sm text-link hover:underline">
          Open Figures
        </Link>
      </div>
    </aside>
  );
}
