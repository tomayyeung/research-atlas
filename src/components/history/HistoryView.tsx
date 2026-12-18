"use client";

import clsx from "clsx";
import { useMemo, useRef, useState, useTransition } from "react";
import { getNoteVersion } from "@/app/actions/notes";
import { Icon } from "@/components/icons/Icon";
import { NotesRenderer, type RenderFigure } from "@/components/notes/NotesRenderer";
import { LocalDate } from "@/components/ui/LocalDate";
import type { EditorFigureData, NoteVersionSummary } from "@/lib/data/notes";
import { deriveNotes } from "@/lib/notes/derive";
import type { NotesDoc } from "@/lib/notes/schema";
import { RestoreVersionButton } from "./RestoreVersionButton";
import { VersionList } from "./VersionList";
import { formatWords, REASONS, sameJson } from "./versions";

type Loaded = { status: "loaded"; doc: NotesDoc } | { status: "error"; error: string };

/**
 * History page body: the version list on the left, a read-only preview of the selected version
 * on the right. Versions load on demand and stay cached; the selection is kept in the URL
 * (?version=…) so a reload or a shared link opens the same version.
 */
export function HistoryView({
  paper,
  current,
  versions,
  initial,
  figures,
}: {
  paper: { id: string; citation: string };
  /** The notes as they are now (revision for the restore conflict check, doc to spot "same as now"). */
  current: { revision: number; doc: NotesDoc };
  versions: NoteVersionSummary[];
  /** The selected version, loaded on the server. */
  initial: { id: string; doc: NotesDoc } | null;
  figures: EditorFigureData[];
}) {
  const [selectedId, setSelectedId] = useState(initial?.id ?? null);
  const [cache, setCache] = useState<Record<string, Loaded>>(() =>
    initial ? { [initial.id]: { status: "loaded", doc: initial.doc } } : {},
  );
  // While a version loads, the previous one stays on screen (dimmed) instead of a blank card.
  const [shownId, setShownId] = useState(initial?.id ?? null);
  const selectedRef = useRef(selectedId);
  const [, startTransition] = useTransition();

  const figureMap = useMemo(
    () => new Map<string, RenderFigure>(figures.map((f) => [f.id, { url: f.url, label: f.label, caption: f.caption }])),
    [figures],
  );

  const select = (id: string) => {
    const cached = cache[id];
    if (id === selectedRef.current && cached?.status !== "error") return;
    selectedRef.current = id;
    setSelectedId(id);
    window.history.replaceState(null, "", `?version=${encodeURIComponent(id)}`);
    if (cached?.status === "loaded") {
      setShownId(id);
      return;
    }
    startTransition(async () => {
      let entry: Loaded;
      try {
        const result = await getNoteVersion(id);
        entry = result.ok ? { status: "loaded", doc: result.doc } : { status: "error", error: result.error };
      } catch {
        entry = { status: "error", error: "Check your connection, then select the version again." };
      }
      setCache((prev) => ({ ...prev, [id]: entry }));
      if (selectedRef.current === id) setShownId(id);
    });
  };

  const selected = versions.find((v) => v.id === selectedId) ?? null;
  const shown = shownId ? cache[shownId] : undefined;
  const loading = selectedId !== shownId;
  const shownMatchesCurrent = useMemo(
    () => shown?.status === "loaded" && sameJson(shown.doc, current.doc),
    [shown, current.doc],
  );
  const isCurrent = !loading && shownMatchesCurrent;

  return (
    <div className="flex flex-1 items-stretch">
      <aside aria-label="Versions" className="w-[300px] shrink-0 border-r border-line bg-surface">
        <div className="sticky top-10 flex max-h-[calc(100vh-40px)] flex-col">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <h2 className="text-title">Versions</h2>
            <span className="font-mono text-mono-sm text-fg-3">{versions.length}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <VersionList versions={versions} selectedId={selectedId} onSelect={select} />
          </div>
          <p className="border-t border-line px-4 py-2 text-caption text-fg-3">
            Saved every few minutes while you edit, and each time you click Done.
          </p>
        </div>
      </aside>

      <div className="min-w-0 flex-1 px-6 pt-5 pb-8">
        {!selected && (
          <p className="mx-auto max-w-[880px] border border-line bg-surface px-8 py-[72px] text-center text-body-sm text-fg-3">
            Select a version on the left to preview it.
          </p>
        )}
        {selected && (
          <section
            aria-label="Version preview"
            aria-busy={loading}
            className="mx-auto max-w-[880px] border border-line bg-surface"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line py-2.5 pr-4 pl-6">
              <h2 className="text-heading">
                <LocalDate iso={selected.createdAt} format="datetime" />
              </h2>
              <p className="text-caption text-fg-3">
                {[REASONS[selected.reason].label, formatWords(selected.wordCount)].filter(Boolean).join(" · ")}
              </p>
              {isCurrent && (
                <span className="border border-line-strong bg-subtle px-1.5 text-caption text-fg-2">
                  Same as your current notes
                </span>
              )}
              <div className="flex-1" />
              <RestoreVersionButton
                paperId={paper.id}
                versionId={selected.id}
                createdAt={selected.createdAt}
                expectedRevision={current.revision}
                disabledReason={
                  loading
                    ? "Loading this version…"
                    : shown?.status !== "loaded"
                      ? "This version couldn't be loaded"
                      : isCurrent
                        ? "This version is the same as your current notes"
                        : undefined
                }
              />
            </div>
            <p className="flex items-center gap-1.5 border-b border-line bg-subtle py-[7px] pr-4 pl-6 text-caption text-fg-2">
              <Icon name="eye" size={12} className="text-fg-3" />
              Read-only preview. {REASONS[selected.reason].description}
            </p>
            <VersionBody entry={shown} loading={loading} citation={paper.citation} figures={figureMap} />
          </section>
        )}
      </div>
    </div>
  );
}

function VersionBody({
  entry,
  loading,
  citation,
  figures,
}: {
  entry: Loaded | undefined;
  loading: boolean;
  citation: string;
  figures: Map<string, RenderFigure>;
}) {
  const footnotes = useMemo(() => (entry?.status === "loaded" ? deriveNotes(entry.doc).footnotes : []), [entry]);

  if (!entry) {
    return <p className="px-8 py-[72px] text-center text-body-sm text-fg-3">Loading this version…</p>;
  }
  if (entry.status === "error") {
    return (
      <div className="flex flex-col items-center gap-2 px-8 py-[72px] text-center">
        <Icon name="x" size={32} className="text-fg-2" />
        <p className="text-heading">Couldn’t load this version</p>
        <p className="max-w-[380px] text-body-sm text-fg-2">{entry.error}</p>
      </div>
    );
  }
  return (
    <div className={clsx("px-8 pt-[22px] pb-7 transition-opacity", loading && "opacity-50")}>
      <NotesRenderer doc={entry.doc} footnotes={footnotes} ctx={{ figures, citation }} />
    </div>
  );
}
