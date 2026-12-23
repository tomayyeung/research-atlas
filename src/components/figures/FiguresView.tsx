"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { deleteFigure, linkFigureToFinding, setFigureCover, updateFigure } from "@/app/actions/figures";
import { AddPaperButton } from "@/components/add-paper/AddPaperProvider";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast";
import {
  NO_FIGURE_FILTERS,
  figureHeading,
  figuresSummary,
  filterFigures,
  groupFiguresByPaper,
  type FigureFilters,
  type FigureItem,
  type FiguresPageData,
} from "@/lib/figures/model";
import {
  applyFigureChange,
  effectiveFigureFilters,
  figuresHref,
  hasActiveFigureFilters,
  papersWithFigures,
  withStableUrls,
  type FigureChange,
} from "@/lib/figures/view";
import { CaptureFromPdfDialog, captureHref } from "./CaptureFromPdfDialog";
import { FigureDetailPanel } from "./FigureDetailPanel";
import { toFigureDetailsInput, type FigureDetailsValue } from "./FigureDetailsFields";
import { FigureFilterBar, type FiguresLayout } from "./FigureFilterBar";
import { FigureTile, figureTileId } from "./FigureTile";
import { UploadFigureDialog } from "./UploadFigureDialog";
import { useFigureUsage } from "./useFigureUsage";

type ScrollTarget = { id: string; block: ScrollLogicalPosition };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const OFFLINE = "Couldn't reach the server. Try again.";

function EmptyBox({ icon, title, children }: { icon: "image" | "filter"; title: string; children: ReactNode }) {
  return (
    <div className="mt-4 flex flex-col items-center gap-2 border border-line bg-surface px-6 py-14 text-center">
      <Icon name={icon} size={32} className="text-fg-3" />
      <p className="text-title">{title}</p>
      {children}
    </div>
  );
}

/**
 * The Figures page (brief §6.8, design 73:2138): every figure across the user's papers, grouped by
 * paper or as one grid, with filters and the selected figure's panel. The Paper filter and the
 * selected figure live in the URL (`/figures?paper=…&figure=…`), so links from elsewhere land on
 * them. Changes show at once and are confirmed by the server's refreshed data.
 */
export function FiguresView({
  data,
  paperParam,
  figureParam,
}: {
  data: FiguresPageData;
  paperParam: string | null;
  figureParam: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [, startTransition] = useTransition();
  const { papers } = data;

  // Figure types: the server's list, replaced by the fresher list each type action returns.
  const [types, setTypes] = useState(data.types);
  const [seenTypes, setSeenTypes] = useState(data.types);
  if (data.types !== seenTypes) {
    setSeenTypes(data.types);
    setTypes(data.types);
  }

  // Every refresh re-signs the image URLs; keep the ones the browser already loaded.
  const [stable, setStable] = useState({ source: data.figures, figures: data.figures });
  let serverFigures = stable.figures;
  if (stable.source !== data.figures) {
    serverFigures = withStableUrls(stable.figures, data.figures);
    setStable({ source: data.figures, figures: serverFigures });
  }
  const [figures, applyChange] = useOptimistic(serverFigures, applyFigureChange);

  const papersById = useMemo(() => new Map(papers.map((p) => [p.id, p])), [papers]);
  const typeNames = useMemo(() => new Map(types.map((t) => [t.id, t.name])), [types]);

  const knownPaper = (id: string | null) => (id && papersById.has(id) ? id : null);
  const [filters, setFilters] = useState<FigureFilters>(() => ({
    ...NO_FIGURE_FILTERS,
    paperId: knownPaper(paperParam),
  }));
  const [layout, setLayout] = useState<FiguresLayout>("grouped");
  const knownFigure = (id: string | null) => (id && data.figures.some((f) => f.id === id) ? id : null);
  const [selectedId, setSelectedId] = useState<string | null>(() => knownFigure(figureParam));
  const [panelOpen, setPanelOpen] = useState(true);
  const [added, setAdded] = useState<FigureItem | null>(null);
  const [scrollTarget, setScrollTarget] = useState<ScrollTarget | null>(() =>
    figureParam ? { id: figureParam, block: "center" } : null,
  );
  const [uploadOpen, setUploadOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);

  // A link to /figures?… while the page is open (the URL otherwise just mirrors this state).
  const [seenParams, setSeenParams] = useState({ paperParam, figureParam });
  if (seenParams.paperParam !== paperParam || seenParams.figureParam !== figureParam) {
    setSeenParams({ paperParam, figureParam });
    if (paperParam !== seenParams.paperParam && paperParam !== filters.paperId) {
      setFilters({ ...filters, paperId: knownPaper(paperParam), finding: { kind: "any" } });
    }
    const linked = knownFigure(figureParam);
    if (linked && linked !== selectedId) {
      setSelectedId(linked);
      setPanelOpen(true);
      setScrollTarget({ id: linked, block: "center" });
    }
  }

  const effective = effectiveFigureFilters(filters, papers, types);
  const visible = useMemo(() => filterFigures(figures, effective), [figures, effective]);
  const groups = useMemo(() => groupFiguresByPaper(visible, papers), [visible, papers]);
  const flat = useMemo(() => groups.flatMap((g) => g.figures), [groups]);
  const totals = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of figures) counts.set(f.paperId, (counts.get(f.paperId) ?? 0) + 1);
    return counts;
  }, [figures]);
  const filterPapers = useMemo(
    () => papersWithFigures(papers, figures, effective.paperId),
    [papers, figures, effective.paperId],
  );
  const active = hasActiveFigureFilters(effective);

  const selected = panelOpen
    ? (figures.find((f) => f.id === selectedId) ??
      (selectedId ? (added?.id === selectedId ? added : null) : (flat[0] ?? null)))
    : null;
  const selectedPaper = selected ? (papersById.get(selected.paperId) ?? null) : null;
  const { usage, reload: reloadUsage } = useFigureUsage(selected?.id ?? null);

  // Scroll a deep-linked or just-added figure into view once its tile exists.
  const scrolled = useRef<ScrollTarget | null>(null);
  useEffect(() => {
    if (!scrollTarget || scrolled.current === scrollTarget) return;
    const tile = document.getElementById(figureTileId(scrollTarget.id));
    if (!tile) return;
    scrolled.current = scrollTarget;
    tile.scrollIntoView({ block: scrollTarget.block });
  }, [scrollTarget, flat]);

  // Mirror the Paper filter and the selection into the URL without a server round trip.
  const syncUrl = (paper: string | null, figure: string | null) => {
    window.history.replaceState(null, "", figuresHref({ paper, figure }));
  };

  const updateFilters = (next: FigureFilters) => {
    setFilters(next);
    if (next.paperId !== effective.paperId) syncUrl(next.paperId, selectedId);
  };

  const clearFilters = () => {
    setFilters(NO_FIGURE_FILTERS);
    syncUrl(null, selectedId);
  };

  const select = (id: string | null) => {
    setSelectedId(id);
    setPanelOpen(id !== null);
    syncUrl(effective.paperId, id);
  };

  // --- Changes ---------------------------------------------------------------------------------

  /** Show `change` at once, run `action`; on failure the change is dropped and a toast says why. */
  function run(
    change: FigureChange,
    action: () => Promise<{ ok: true } | { ok: false; error: string }>,
    failure: string,
    onDone?: (ok: boolean) => void,
  ) {
    startTransition(async () => {
      applyChange(change);
      let ok = false;
      try {
        const result = await action();
        ok = result.ok;
        if (!result.ok) toast.error(failure, result.error);
      } catch {
        toast.error(failure, OFFLINE);
      }
      onDone?.(ok);
    });
  }

  const runAsync = (
    change: FigureChange,
    action: () => Promise<{ ok: true } | { ok: false; error: string }>,
    failure: string,
  ) => new Promise<boolean>((resolve) => run(change, action, failure, resolve));

  function linkFinding(figure: FigureItem, findingId: string | null) {
    if (figure.findingId === findingId) return;
    run(
      { kind: "patch", id: figure.id, patch: { findingId } },
      () => linkFigureToFinding(figure.id, findingId),
      "Couldn't link the figure",
      () => reloadUsage(figure.id),
    );
  }

  function toggleCover(figure: FigureItem) {
    run(
      { kind: "cover", id: figure.id, paperId: figure.paperId, on: !figure.isCover },
      () => setFigureCover(figure.id, !figure.isCover),
      "Couldn't change the cover",
    );
  }

  function saveDetails(figure: FigureItem, value: FigureDetailsValue) {
    const input = toFigureDetailsInput(value);
    return runAsync(
      {
        kind: "patch",
        id: figure.id,
        patch: {
          label: input.label?.trim() || null,
          title: input.title?.trim() ?? "",
          caption: input.caption?.trim() ?? "",
          typeId: input.typeId ?? null,
          source: input.source ?? figure.source,
          sourcePage: input.sourcePage ?? null,
        },
      },
      () => updateFigure(figure.id, input),
      "Couldn't save the figure",
    );
  }

  function saveInterpretation(figure: FigureItem, text: string) {
    return runAsync(
      { kind: "patch", id: figure.id, patch: { interpretation: text.trim() } },
      () => updateFigure(figure.id, { interpretation: text }),
      "Couldn't save your interpretation",
    );
  }

  function removeFigure(figure: FigureItem) {
    // Select the next figure along (or the previous one) right away.
    const index = flat.findIndex((f) => f.id === figure.id);
    const neighbor = flat[index + 1] ?? flat[index - 1] ?? null;
    select(neighbor?.id ?? null);
    return runAsync(
      { kind: "remove", id: figure.id },
      () => deleteFigure(figure.id),
      "Couldn't delete the figure",
    ).then((ok) => {
      if (ok) toast.success("Figure deleted", figureHeading(figure));
      else select(figure.id);
      return ok;
    });
  }

  function onUploaded(figure: FigureItem) {
    setUploadOpen(false);
    setAdded(figure);
    // Make sure the new figure is in view: drop filters that would hide it.
    let nextFilters = filters;
    if (filterFigures([figure], effective).length === 0) {
      nextFilters = { ...NO_FIGURE_FILTERS, paperId: effective.paperId ? figure.paperId : null };
      setFilters(nextFilters);
    }
    setSelectedId(figure.id);
    setPanelOpen(true);
    setScrollTarget({ id: figure.id, block: "center" });
    syncUrl(nextFilters.paperId, figure.id);
    toast.success("Figure added", figureHeading(figure));
  }

  function captureFromPdf() {
    const paper = effective.paperId ? papersById.get(effective.paperId) : undefined;
    if (paper?.hasPdf) router.push(captureHref(paper.id));
    else setCaptureOpen(true);
  }

  // --- Render ----------------------------------------------------------------------------------

  const tile = (figure: FigureItem) => {
    const paper = papersById.get(figure.paperId);
    return (
      <li key={figure.id} className="flex">
        <FigureTile
          figure={figure}
          typeName={figure.typeId ? (typeNames.get(figure.typeId) ?? null) : null}
          finding={figure.findingId ? (paper?.findings.find((f) => f.id === figure.findingId) ?? null) : null}
          selected={selected?.id === figure.id}
          onSelect={() => select(figure.id)}
        />
      </li>
    );
  };

  const actions = (
    <>
      <Button icon="image" onClick={captureFromPdf} disabled={papers.length === 0}>
        Capture from PDF
      </Button>
      <Button variant="primary" icon="upload" onClick={() => setUploadOpen(true)} disabled={papers.length === 0}>
        Upload figure
      </Button>
    </>
  );

  const filteredPaper = effective.paperId ? papersById.get(effective.paperId) : undefined;
  const filteredPaperEmpty = filteredPaper && !totals.get(filteredPaper.id);

  let content: ReactNode;
  if (figures.length === 0) {
    content = (
      <EmptyBox icon="image" title="No figures yet">
        {papers.length === 0 ? (
          <>
            <p className="max-w-[420px] text-body-sm text-fg-3">
              Figures belong to papers. Add a paper to your library first, then upload its figures or capture them from
              its PDF.
            </p>
            <AddPaperButton className="mt-2" />
          </>
        ) : (
          <>
            <p className="max-w-[440px] text-body-sm text-fg-3">
              Upload an image of a figure, or capture one straight from a paper’s PDF by dragging a box around it. Then
              link figures to findings, write what they mean to you, and pick a cover for each paper.
            </p>
            <div className="mt-2 flex gap-2">{actions}</div>
          </>
        )}
      </EmptyBox>
    );
  } else if (visible.length === 0) {
    content =
      filteredPaperEmpty && !hasActiveFigureFilters({ ...effective, paperId: null }) ? (
        <EmptyBox icon="image" title={`${filteredPaper.citation} has no figures yet`}>
          <p className="max-w-[420px] text-body-sm text-fg-3">
            Upload an image of one of its figures{filteredPaper.hasPdf ? ", or capture one from its PDF" : ""}.
          </p>
          <div className="mt-2 flex gap-2">{actions}</div>
          <button type="button" onClick={clearFilters} className="mt-1 text-body-sm text-link hover:underline">
            Show all figures
          </button>
        </EmptyBox>
      ) : (
        <EmptyBox icon="filter" title="No figures match these filters">
          <button type="button" onClick={clearFilters} className="text-body-sm text-link hover:underline">
            Clear filters
          </button>
        </EmptyBox>
      );
  } else if (layout === "all") {
    content = (
      <ul aria-label="Figures" className="mt-3 flex flex-wrap gap-3">
        {flat.map(tile)}
      </ul>
    );
  } else {
    content = groups.map(({ paper, figures: paperFigures }) => {
      const total = totals.get(paper.id) ?? paperFigures.length;
      return (
        <section key={paper.id} aria-label={`${paper.citation}: figures`} className="mt-4">
          <div className="flex items-center gap-2 border-b border-line-strong py-1.5">
            <h2 className="shrink-0 text-title">{paper.citation}</h2>
            <div className="min-w-0 flex-1">
              <Link
                href={`/papers/${paper.id}`}
                title={paper.title}
                className="block w-fit max-w-full truncate text-body-sm text-link hover:underline"
              >
                {paper.title}
                {paper.journal ? ` · ${paper.journal}` : ""}
              </Link>
            </div>
            <span className="shrink-0 font-mono text-mono-sm text-fg-3">
              {paperFigures.length < total ? `${paperFigures.length} of ${total} figures` : plural(total, "figure")}
            </span>
            <Link href={`/papers/${paper.id}`} className="shrink-0 text-body-sm text-link hover:underline">
              Open entry
            </Link>
          </div>
          <ul aria-label={`Figures from ${paper.citation}`} className="mt-3 flex flex-wrap gap-3">
            {paperFigures.map(tile)}
          </ul>
        </section>
      );
    });
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 overflow-y-auto px-5 pt-3.5 pb-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-sm">
          <Link href="/library" className="text-link hover:underline">
            Research Atlas
          </Link>
          <Icon name="chevron-right" size={12} className="text-fg-3" />
          <span aria-current="page" className="text-fg-2">
            Figures
          </span>
        </nav>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h1 className="text-page-title">Figures</h1>
          {figures.length > 0 && (
            <p className="text-body text-fg-3" aria-live="polite">
              {figuresSummary(figures)}
              {active && ` · ${visible.length} shown`}
            </p>
          )}
          {active && visible.length > 0 && (
            <button type="button" onClick={clearFilters} className="text-body text-link hover:underline">
              Clear filters
            </button>
          )}
          <div className="flex-1" />
          {actions}
        </div>

        {figures.length > 0 && (
          <div className="mt-3">
            <FigureFilterBar
              filters={effective}
              onChange={updateFilters}
              papers={filterPapers}
              types={types}
              layout={layout}
              onLayoutChange={setLayout}
            />
          </div>
        )}

        {content}
      </div>

      {selected && (
        <div className="hidden w-[400px] shrink-0 border-l border-line lg:block">
          <FigureDetailPanel
            key={selected.id}
            figure={selected}
            paper={selectedPaper}
            types={types}
            onTypesChange={setTypes}
            usage={usage}
            onClose={() => select(null)}
            onLinkFinding={(findingId) => linkFinding(selected, findingId)}
            onToggleCover={() => toggleCover(selected)}
            onSaveDetails={(value) => saveDetails(selected, value)}
            onSaveInterpretation={(text) => saveInterpretation(selected, text)}
            onDelete={() => removeFigure(selected)}
          />
        </div>
      )}

      <UploadFigureDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        papers={papers}
        defaultPaperId={effective.paperId ?? selected?.paperId ?? null}
        types={types}
        onTypesChange={setTypes}
        onUploaded={onUploaded}
      />
      <CaptureFromPdfDialog open={captureOpen} onOpenChange={setCaptureOpen} papers={papers} />
    </div>
  );
}
