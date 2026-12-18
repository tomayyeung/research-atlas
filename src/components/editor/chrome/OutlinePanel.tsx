"use client";

import clsx from "clsx";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import type { SectionSummary } from "@/lib/notes/schema";

export const FOOTNOTES_ANCHOR = "editor-footnotes";

type Drag = { id: string; from: number; startY: number; active: boolean; to: number; lineTop: number };

/**
 * "On this page" (design 68:1226): the note's sections with filled / empty markers, scroll-spy
 * highlighting, click to scroll, and reordering — drag a row (pointer), or focus it and press
 * Alt+↑ / Alt+↓. Auto sections (Paper details, Tags) aren't listed, as on the entry page; they
 * keep their place when other sections move around them.
 */
export function OutlinePanel({
  sections,
  hasFootnotes,
  current,
  onSelect,
  onMove,
}: {
  sections: SectionSummary[];
  hasFootnotes: boolean;
  current: string | null;
  onSelect: (id: string) => void;
  /** Move a section before another (null = to the end); omitted while reordering isn't possible. */
  onMove?: (sectionId: string, beforeId: string | null) => void;
}) {
  const visible = sections.filter((s) => !s.auto);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  const focusAfterMove = useRef<string | null>(null);
  const suppressClick = useRef(false);
  const hintId = useId();

  useEffect(() => {
    const id = focusAfterMove.current;
    if (!id) return;
    focusAfterMove.current = null;
    listRef.current
      ?.querySelector<HTMLButtonElement>(`[data-section-id="${CSS.escape(id)}"] [data-outline-entry]`)
      ?.focus();
  });

  /** The section a drop at gap `index` (0…n) lands before; after the last row it skips past auto sections. */
  const beforeIdAt = (index: number): string | null => {
    if (index < visible.length) return visible[index]!.id;
    const last = visible[visible.length - 1];
    if (!last) return null;
    return sections.slice(sections.indexOf(last) + 1)[0]?.id ?? null;
  };

  const move = (from: number, to: number) => {
    const section = visible[from];
    if (!onMove || !section || to === from || to === from + 1) return;
    onMove(section.id, beforeIdAt(to));
    const position = to > from ? to : to + 1;
    setAnnouncement(`Moved “${section.title}” to position ${position} of ${visible.length}.`);
  };

  const rows = () => [...(listRef.current?.querySelectorAll<HTMLElement>("[data-section-row]") ?? [])];

  const onPointerDown = (event: PointerEvent<HTMLLIElement>, index: number) => {
    if (!onMove || event.button !== 0) return;
    setDrag({ id: visible[index]!.id, from: index, startY: event.clientY, active: false, to: index, lineTop: 0 });
  };

  const onPointerMove = (event: PointerEvent<HTMLLIElement>) => {
    if (!drag) return;
    if (!drag.active && Math.abs(event.clientY - drag.startY) < 4) return;
    if (!drag.active) event.currentTarget.setPointerCapture(event.pointerId);
    const elements = rows();
    const to = elements.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2 < event.clientY;
    }).length;
    const list = listRef.current!.getBoundingClientRect();
    const edge =
      elements[to]?.getBoundingClientRect().top ?? elements[elements.length - 1]!.getBoundingClientRect().bottom;
    setDrag({ ...drag, active: true, to, lineTop: edge - list.top - 1 });
  };

  const endDrag = (commit: boolean) => {
    if (drag?.active) {
      suppressClick.current = true;
      if (commit) move(drag.from, drag.to);
    }
    setDrag(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const up = event.key === "ArrowUp";
    if (event.altKey) {
      if (!onMove || (up && index === 0) || (!up && index >= visible.length - 1)) return;
      focusAfterMove.current = visible[index]!.id;
      move(index, up ? index - 1 : index + 2);
      return;
    }
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("[data-outline-entry]");
    buttons?.[index + (up ? -1 : 1)]?.focus();
  };

  const entry = (id: string, title: string, filled: boolean, index?: number) => {
    const isCurrent = id === current;
    return (
      <button
        type="button"
        data-outline-entry=""
        onKeyDown={index === undefined ? undefined : (event) => onKeyDown(event, index)}
        aria-current={isCurrent ? "location" : undefined}
        aria-describedby={onMove && id !== FOOTNOTES_ANCHOR ? hintId : undefined}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          onSelect(id);
        }}
        className={clsx(
          "flex h-[26px] min-w-0 flex-1 items-center gap-2 pr-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sel-line",
          isCurrent
            ? "border-l-2 border-neutral-strong bg-selected pl-2 text-label text-fg"
            : clsx("pl-2.5 text-body-sm hover:bg-selected/60", filled ? "text-fg" : "text-fg-3"),
        )}
      >
        <span aria-hidden className={clsx("size-[7px] shrink-0", filled ? "bg-ok" : "border border-draft")} />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="sr-only">{filled ? "(has notes)" : "(empty)"}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label="On this page"
      className="flex w-[200px] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface px-2.5 py-4"
    >
      <div className="flex items-baseline gap-2 px-1 pb-2">
        <h2 className="eyebrow">On this page</h2>
        <span className="flex-1" />
        <span className={clsx("text-caption text-fg-3", !onMove && "opacity-50")}>Drag to reorder</span>
      </div>
      <p id={hintId} className="sr-only">
        Press Alt with the up or down arrow to move this section.
      </p>
      {visible.length === 0 && !hasFootnotes ? (
        <p className="px-1 text-caption text-fg-3">No sections yet. Add a Heading 2 to start one.</p>
      ) : (
        <ol ref={listRef} className="relative flex flex-col gap-0.5">
          {visible.map((section, index) => (
            <li
              key={section.id}
              data-section-row=""
              data-section-id={section.id}
              onPointerDown={(event) => onPointerDown(event, index)}
              onPointerMove={onPointerMove}
              onPointerUp={() => endDrag(true)}
              onPointerCancel={() => endDrag(false)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && drag) {
                  event.preventDefault();
                  endDrag(false);
                }
              }}
              className={clsx(
                "flex items-center gap-0.5",
                drag?.active && drag.id === section.id && "opacity-50",
                drag?.active && "select-none",
              )}
            >
              <span
                aria-hidden
                className={clsx(
                  "flex w-[14px] shrink-0 justify-center text-fg-3",
                  onMove ? "cursor-grab" : "opacity-40",
                )}
              >
                <Icon name="grip" size={14} />
              </span>
              {entry(section.id, section.title, section.filled, index)}
            </li>
          ))}
          {hasFootnotes && (
            <li className="flex items-center gap-0.5">
              <span className="w-[14px] shrink-0" />
              {entry(FOOTNOTES_ANCHOR, "Footnotes", true)}
            </li>
          )}
          {drag?.active && (
            <span
              aria-hidden
              className="pointer-events-none absolute right-0 left-0 h-0.5 bg-sel-line"
              style={{ top: drag.lineTop }}
            />
          )}
        </ol>
      )}
      <p className="mt-2.5 px-1 text-caption text-fg-3">
        Highlights the section you are reading as you scroll. Every section is on one page.
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </nav>
  );
}
