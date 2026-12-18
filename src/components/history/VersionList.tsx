"use client";

import clsx from "clsx";
import { useId, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { Skeleton } from "@/components/ui/bits";
import type { NoteVersionSummary } from "@/lib/data/notes";
import { formatDateTime } from "@/lib/format";
import { formatWords, groupByDay, REASONS, timeOf } from "./versions";

const subscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

/**
 * Versions grouped by day, newest first. Days and times are the viewer's local ones, which the
 * server can't know, so the list renders after hydration (a skeleton until then).
 * One Tab stop (roving tabindex: only the selected version is tabbable); ↑/↓ and Home/End move
 * the selection.
 */
export function VersionList({
  versions,
  selectedId,
  onSelect,
}: {
  versions: NoteVersionSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const hydrated = useSyncExternalStore(subscribe, onClient, onServer);
  const listRef = useRef<HTMLDivElement>(null);
  const hintId = useId();

  if (!hydrated) {
    return (
      <div className="flex flex-col gap-2 px-4 py-3" aria-hidden>
        {versions.slice(0, 8).map((v) => (
          <Skeleton key={v.id} className="h-[18px]" />
        ))}
      </div>
    );
  }

  const move = (event: KeyboardEvent) => {
    const index = versions.findIndex((v) => v.id === selectedId);
    const last = versions.length - 1;
    const next =
      event.key === "ArrowDown"
        ? Math.min(last, index + 1)
        : event.key === "ArrowUp"
          ? Math.max(0, index - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    const id = versions[next]!.id;
    onSelect(id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-version="${id}"]`)?.focus();
  };

  // The selected version is the list's one Tab stop (the newest one if none is selected yet).
  const tabStop = versions.some((v) => v.id === selectedId) ? selectedId : (versions[0]?.id ?? null);

  return (
    <div ref={listRef} role="group" aria-label="Saved versions" aria-describedby={hintId} onKeyDown={move}>
      <p id={hintId} className="sr-only">
        Use the up and down arrow keys to move between versions.
      </p>
      {groupByDay(versions).map((group) => (
        <section key={group.key} aria-label={group.label}>
          <h3 className="sticky top-0 z-[1] border-b border-line bg-subtle px-4 py-[5px] eyebrow">{group.label}</h3>
          <ol>
            {group.items.map((v) => {
              const selected = v.id === selectedId;
              const words = formatWords(v.wordCount);
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    data-version={v.id}
                    tabIndex={v.id === tabStop ? 0 : -1}
                    aria-current={selected ? "true" : undefined}
                    title={formatDateTime(v.createdAt)}
                    onClick={() => onSelect(v.id)}
                    className={clsx(
                      "flex h-[30px] w-full items-center gap-2.5 border-b border-line pr-4 text-left outline-offset-[-2px]",
                      selected ? "border-l-2 border-l-neutral-strong bg-selected pl-3.5" : "pl-4 hover:bg-subtle",
                    )}
                  >
                    <span className="w-[38px] shrink-0 font-mono text-mono-sm text-fg-2">{timeOf(v.createdAt)}</span>
                    <span
                      className={clsx(
                        "min-w-0 flex-1 truncate",
                        selected ? "text-label text-fg" : "text-body-sm",
                        !selected && (v.reason === "auto" ? "text-fg-2" : "text-fg"),
                      )}
                    >
                      {REASONS[v.reason].label}
                    </span>
                    {words && <span className="shrink-0 text-caption text-fg-3">{words}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
