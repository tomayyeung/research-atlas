"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { anchorHighlight, createHighlight, deleteHighlight, updateHighlightNote } from "@/app/actions/highlights";
import { uploadFigure } from "@/app/actions/figures";
import { getPdfUrls } from "@/app/actions/pdf";
import { toolClass } from "@/components/editor/chrome/ToolButton";
import {
  appendFigureDetails,
  emptyFigureDetails,
  type FigureDetailsValue,
} from "@/components/figures/FigureDetailsFields";
import { Icon } from "@/components/icons/Icon";
import { PdfCanvas, type FindUpdate, type PdfCanvasHandle } from "@/components/pdf/PdfCanvas";
import type { PdfDocument } from "@/components/pdf/pdfjs";
import { ButtonLink } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast";
import type { CapturedRegion } from "@/lib/data/figures";
import type { HighlightInfo } from "@/lib/data/papers";
import type { ViewerData } from "@/lib/data/pdf";
import type { FigureType } from "@/lib/figures/model";
import { roundRect } from "@/lib/pdf/capture";
import { viewerReturnHref, type ViewerOrigin, type ViewerTool as StartTool } from "@/lib/pdf/links";
import { hitRects, rectsOrigin, type HighlightRect } from "@/lib/pdf/rects";
import { sectionAt } from "@/lib/pdf/text";
import { queueQuote } from "@/lib/pending-insert";
import { CaptureForm } from "./capture/CaptureForm";
import { CaptureDraftRect } from "./capture/CaptureOverlay";
import { renderCaptureImage } from "./capture/render";
import { createCaptureStore } from "./capture/store";
import { useCaptureTool } from "./capture/useCaptureTool";
import { HighlightsPanel } from "./HighlightsPanel";
import { PageOverlay } from "./PageOverlay";
import { isTwoColumnPage, locateInPage, pageAtPoint, readSelection, type PageSelection } from "./selection";
import { Thumbnails } from "./Thumbnails";
import { FindField, ViewerBar, ViewerTools, type ViewerTool } from "./ViewerChrome";

type Popup = { kind: "selection"; selections: PageSelection[] } | { kind: "highlight"; id: string };

const NO_TEXT = "This PDF has no selectable text (it may be a scan), so it can’t be highlighted or searched.";
const UNDO_MS = 8000;
/** How long "Show in PDF" emphasizes the figure's region. */
const EMPHASIS_MS = 4000;
/** Signed URLs last an hour; fetch fresh ones for Download after this. */
const URL_MAX_AGE_MS = 50 * 60 * 1000;

/** Typing in a field (or an editable element): single-key shortcuts don't apply. */
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/** Bounding box of the first line of a set of rects (where popups anchor). */
function firstLine(rects: HighlightRect[]): HighlightRect {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  return sorted[0] ?? { x: 0.5, y: 0.1, width: 0, height: 0 };
}

/**
 * Full-screen PDF viewer (brief §6.7, design 73:2653): read the paper, highlight passages (with
 * notes), copy or insert quotes into the notes, find text, capture figures. Highlights and
 * figures save immediately.
 */
export function PdfViewerScreen({
  data,
  from,
  initialPage,
  initialHighlightId,
  initialTool = null,
  openFind,
}: {
  data: ViewerData;
  from: ViewerOrigin;
  initialPage: number | null;
  initialHighlightId: string | null;
  /** A tool to start in (`?tool=capture`, from the Figures page's "Capture from PDF"). */
  initialTool?: StartTool | null;
  openFind: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const paperId = data.paper.id;
  const pdf = data.pdf;
  const canHighlight = pdf?.textStatus !== "empty";
  const textTool: ViewerTool = canHighlight ? "highlight" : "select";
  const shownFigure = data.figure;
  const returnHref = viewerReturnHref(paperId, from, shownFigure?.id);
  const backLabel =
    from === "editor" ? "Back to notes editor" : from === "figures" ? "Back to Figures" : "Back to paper";

  // Server re-renders (refresh() after each save) bring new props; this screen's state stays the source of truth.
  const [highlights, setHighlights] = useState<HighlightInfo[]>(data.highlights);
  const [tool, setTool] = useState<ViewerTool>(initialTool === "capture" ? "capture" : textTool);
  /** The text tool to go back to when leaving Capture figure. */
  const lastTextTool = useRef<ViewerTool>(textTool);
  const [regions, setRegions] = useState<CapturedRegion[]>(data.capturedRegions);
  const [figureTypes, setFigureTypes] = useState<FigureType[]>(data.figureTypes);
  const [details, setDetails] = useState<FigureDetailsValue>(() => emptyFigureDetails());
  const [captureSaving, setCaptureSaving] = useState(false);
  /** Redraw was chosen: the form waits (keeping its details) for a new rectangle. */
  const [redrawing, setRedrawing] = useState(false);
  const [emphasizedId, setEmphasizedId] = useState<string | null>(null);
  const [captureStore] = useState(createCaptureStore);
  const [handle, setHandle] = useState<PdfCanvasHandle | null>(null);
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [page, setPage] = useState(initialPage ?? 1);
  const [scale, setScale] = useState<number | null>(null);
  const [findOpen, setFindOpen] = useState(openFind && canHighlight);
  const [findUpdate, setFindUpdate] = useState<FindUpdate | null>(null);
  const [activeId, setActiveId] = useState<string | null>(initialHighlightId);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const [savedMarkerId, setSavedMarkerId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [undo, setUndo] = useState<HighlightInfo | null>(null);
  const [saving, setSaving] = useState(false);
  /** Set once Insert into notes starts navigating, so a double click can't queue twice. */
  const [leaving, setLeaving] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState(pdf?.downloadUrl ?? null);
  const urlsAt = useRef<number | null>(null);

  const handleRef = useRef<PdfCanvasHandle | null>(null);
  const highlightsRef = useRef(highlights);
  const attempted = useRef(new Set<string>());
  /** A highlight to scroll to once the viewer has located it (it had no saved position). */
  const scrollWhenAnchored = useRef<string | null>(initialHighlightId);

  useEffect(() => {
    highlightsRef.current = highlights;
  }, [highlights]);

  useEffect(() => {
    urlsAt.current = Date.now();
  }, []);

  /** Download with a fresh signed URL if the page has been open for a long time. */
  const download = useCallback(
    async (event: { preventDefault(): void }) => {
      if (urlsAt.current !== null && Date.now() - urlsAt.current < URL_MAX_AGE_MS) return;
      event.preventDefault();
      const result = await getPdfUrls(paperId).catch(() => null);
      if (!result?.ok) {
        toast.error("Couldn’t download the PDF", result?.error ?? "Check your connection and try again.");
        return;
      }
      urlsAt.current = Date.now();
      setDownloadUrl(result.downloadUrl);
      window.location.assign(result.downloadUrl);
    },
    [paperId, toast],
  );

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [undo]);

  const byPage = useMemo(() => {
    const map = new Map<number, HighlightInfo[]>();
    for (const h of highlights) map.set(h.page, [...(map.get(h.page) ?? []), h]);
    return map;
  }, [highlights]);
  const markedPages = useMemo(() => new Set(byPage.keys()), [byPage]);
  const regionsByPage = useMemo(() => {
    const map = new Map<number, CapturedRegion[]>();
    for (const r of regions) map.set(r.page, [...(map.get(r.page) ?? []), r]);
    return map;
  }, [regions]);

  const leave = useCallback(() => router.push(returnHref), [router, returnHref]);

  // --- Navigation -----------------------------------------------------------------------------

  const goToHighlight = useCallback((h: HighlightInfo) => {
    setActiveId(h.id);
    if (h.rects.length) {
      handleRef.current?.goToPage(h.page, { y: rectsOrigin(h.rects).y });
    } else {
      scrollWhenAnchored.current = h.id;
      handleRef.current?.goToPage(h.page);
    }
  }, []);

  const onDestroy = useCallback(() => {
    handleRef.current = null;
    setHandle(null);
    setDoc(null);
  }, []);

  const onReady = useCallback(
    (h: PdfCanvasHandle) => {
      handleRef.current = h;
      setHandle(h);
      setDoc(h.doc);
      setScale(h.viewer.currentScale);
      const target = initialHighlightId ? highlightsRef.current.find((x) => x.id === initialHighlightId) : undefined;
      if (target) {
        goToHighlight(target);
      } else if (shownFigure?.page) {
        // "Show in PDF": the figure's page, at its captured region (emphasized for a moment).
        h.goToPage(shownFigure.page, shownFigure.rect ? { y: shownFigure.rect.y } : undefined);
        if (shownFigure.rect) setEmphasizedId(shownFigure.id);
      }
    },
    [initialHighlightId, goToHighlight, shownFigure],
  );

  useEffect(() => {
    if (!emphasizedId) return;
    const t = setTimeout(() => setEmphasizedId(null), EMPHASIS_MS);
    return () => clearTimeout(t);
  }, [emphasizedId]);

  /** Find seeded / older highlights (saved without a position) by their quote once their page has text. */
  const onTextLayerRendered = useCallback((pageNumber: number) => {
    const el = handleRef.current?.pageElement(pageNumber);
    if (!el) return;
    for (const h of highlightsRef.current) {
      if (h.page !== pageNumber || h.rects.length || attempted.current.has(h.id)) continue;
      attempted.current.add(h.id);
      const rects = locateInPage(el, h.quote);
      if (!rects) continue;
      setHighlights((list) => list.map((x) => (x.id === h.id ? { ...x, rects } : x)));
      void anchorHighlight(h.id, rects);
      if (scrollWhenAnchored.current === h.id) {
        scrollWhenAnchored.current = null;
        handleRef.current?.goToPage(h.page, { y: rectsOrigin(rects).y });
      }
    }
  }, []);

  // --- Saving ---------------------------------------------------------------------------------

  const saveSelections = useCallback(
    async (selections: PageSelection[]): Promise<HighlightInfo[]> => {
      setSaving(true);
      const created: HighlightInfo[] = [];
      for (const s of selections) {
        const origin = rectsOrigin(s.rects);
        const pageEl = handleRef.current?.pageElement(s.page);
        const result = await createHighlight({
          paperId,
          page: s.page,
          rects: s.rects,
          quote: s.quote,
          sectionLabel: sectionAt(data.headings, s.page, origin.x, origin.y, {
            twoColumn: pageEl ? isTwoColumnPage(pageEl) : false,
          }),
        });
        if (!result.ok) {
          toast.error("Highlight not saved", result.error);
          break;
        }
        created.push(result.highlight);
      }
      setSaving(false);
      window.getSelection()?.removeAllRanges();
      if (created.length) {
        setHighlights((list) => [...list, ...created]);
        setNewIds((ids) => new Set([...ids, ...created.map((c) => c.id)]));
        setSavedMarkerId(created[created.length - 1].id);
        setActiveId(created[created.length - 1].id);
      }
      return created;
    },
    [paperId, data.headings, toast],
  );

  const highlightSelection = useCallback(
    async (selections: PageSelection[], withNote: boolean) => {
      setPopup(null);
      const created = await saveSelections(selections);
      const last = created[created.length - 1];
      if (!last) return;
      if (withNote) setEditingNoteId(last.id);
      else setPopup({ kind: "highlight", id: last.id });
    },
    [saveSelections],
  );

  const insertIntoNotes = useCallback(
    (list: HighlightInfo[]) => {
      if (leaving) return;
      setLeaving(true);
      for (const h of list) {
        queueQuote(paperId, { highlightId: h.id, quote: h.quote, page: h.page, sectionLabel: h.sectionLabel });
      }
      router.push(`/papers/${paperId}/edit`);
    },
    [paperId, router, leaving],
  );

  const copyQuote = useCallback(
    async (quote: string, pageNumber: number) => {
      try {
        await navigator.clipboard.writeText(`“${quote}” (${data.paper.citation}, p. ${pageNumber})`);
        toast.success("Quote copied", `With its citation and page (p. ${pageNumber}).`);
      } catch {
        toast.error("Couldn’t copy the quote", "Your browser blocked clipboard access.");
      }
    },
    [data.paper.citation, toast],
  );

  const removeHighlight = useCallback(
    async (h: HighlightInfo) => {
      setPopup(null);
      setEditingNoteId((id) => (id === h.id ? null : id));
      setActiveId((id) => (id === h.id ? null : id));
      setHighlights((list) => list.filter((x) => x.id !== h.id));
      const result = await deleteHighlight(h.id);
      if (!result.ok) {
        setHighlights((list) => [...list, h]);
        toast.error("Highlight not deleted", result.error);
        return;
      }
      setUndo(h);
    },
    [toast],
  );

  const undoDelete = useCallback(async () => {
    const h = undo;
    if (!h) return;
    setUndo(null);
    const result = await createHighlight({
      id: h.id,
      paperId,
      page: h.page,
      rects: h.rects,
      quote: h.quote,
      note: h.note,
      sectionLabel: h.sectionLabel,
    });
    if (!result.ok) {
      toast.error("Couldn’t restore the highlight", result.error);
      return;
    }
    setHighlights((list) => [...list, result.highlight]);
  }, [undo, paperId, toast]);

  const saveNote = useCallback(
    async (h: HighlightInfo, note: string) => {
      const result = await updateHighlightNote(h.id, note);
      if (!result.ok) {
        toast.error("Note not saved", result.error);
        return false;
      }
      setHighlights((list) => list.map((x) => (x.id === h.id ? result.highlight : x)));
      return true;
    },
    [toast],
  );

  // --- Pointer and keyboard -------------------------------------------------------------------

  const latest = useRef({ tool, canHighlight, highlightSelection, saving });
  useEffect(() => {
    latest.current = { tool, canHighlight, highlightSelection, saving };
  });

  useEffect(() => {
    const container = handle?.container;
    if (!container) return;

    const afterSelect = (clientX: number | null, clientY: number | null) => {
      const { tool, canHighlight, highlightSelection, saving } = latest.current;
      // Capture figure handles the pointer itself (useCaptureTool).
      if (tool === "capture") return;
      const selections = readSelection(container);
      if (selections.length) {
        if (!canHighlight || saving) return;
        if (tool === "select") setPopup({ kind: "selection", selections });
        else void highlightSelection(selections, tool === "highlight-note");
        return;
      }
      if (clientX === null || clientY === null) return;
      const at = pageAtPoint(container, clientX, clientY);
      const hit = at
        ? highlightsRef.current.find((h) => h.page === at.page && hitRects(h.rects, at.x, at.y))
        : undefined;
      if (hit) {
        setActiveId(hit.id);
        setPopup({ kind: "highlight", id: hit.id });
      } else {
        setPopup(null);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if ((e.target as Element | null)?.closest?.("[data-viewer-popup], a")) return;
      // Let the browser finish updating the selection first.
      setTimeout(() => afterSelect(e.clientX, e.clientY), 0);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.shiftKey && (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")) afterSelect(null, null);
    };
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("keyup", onKeyUp);
    return () => {
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("keyup", onKeyUp);
    };
  }, [handle]);

  // --- Capture figure -------------------------------------------------------------------------

  const pageElement = useCallback((n: number) => handle?.pageElement(n) ?? null, [handle]);
  const capturePage = useCaptureTool({
    container: handle?.container ?? null,
    active: tool === "capture",
    store: captureStore,
    pageElement,
  });

  /** Pick a tool. Capture figure toggles: choosing it again goes back to the text tool. */
  const chooseTool = useCallback(
    (next: ViewerTool) => {
      if (next === "capture" && tool === "capture") next = lastTextTool.current;
      if (next === tool) return;
      if (next === "capture") {
        lastTextTool.current = tool;
        setPopup(null);
        setEditingNoteId(null);
        window.getSelection()?.removeAllRanges();
      } else if (tool === "capture") {
        setDetails(emptyFigureDetails());
        setRedrawing(false);
      }
      setTool(next);
    },
    [tool],
  );

  const cancelCapture = useCallback(() => {
    captureStore.set(null);
    setDetails(emptyFigureDetails());
    setRedrawing(false);
  }, [captureStore]);

  const redrawCapture = useCallback(() => {
    captureStore.set(null);
    setRedrawing(true);
  }, [captureStore]);

  const saveCapture = useCallback(async () => {
    const draft = captureStore.get();
    const current = handleRef.current;
    if (!draft || draft.drawing || !current || captureSaving) return;
    const pageEl = current.pageElement(draft.page);
    const shownWidth = pageEl ? draft.rect.width * pageEl.getBoundingClientRect().width : 0;
    const rect = roundRect(draft.rect);
    setCaptureSaving(true);
    try {
      const image = await renderCaptureImage(current.doc, draft.page, rect, shownWidth);
      const form = new FormData();
      form.set("paperId", paperId);
      form.set("image", new File([image], `page-${draft.page}-figure.png`, { type: "image/png" }));
      appendFigureDetails(form, { ...details, source: "main", sourcePage: String(draft.page) });
      form.set("captureRect", JSON.stringify(rect));
      const result = await uploadFigure(form);
      if (!result.ok) {
        toast.error("Figure not saved", result.error);
        return;
      }
      const figure = result.figure;
      setRegions((list) => [
        ...list,
        { id: figure.id, label: figure.label, title: figure.title, page: draft.page, rect: figure.captureRect ?? rect },
      ]);
      // Ready for the next figure (still in Capture figure).
      captureStore.set(null);
      setDetails(emptyFigureDetails());
      setRedrawing(false);
      toast.success(`${figure.label?.trim() || "Figure"} saved to Figures`, undefined, {
        label: "View",
        href: `/figures?figure=${figure.id}`,
      });
    } catch (err) {
      console.error("Capture figure", err);
      toast.error("Figure not saved", "Check your connection and try again.");
    } finally {
      setCaptureSaving(false);
    }
  }, [captureStore, captureSaving, paperId, details, toast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && canHighlight) {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === "Escape" && popup) {
        setPopup(null);
        window.getSelection()?.removeAllRanges();
      } else if (e.key === "Escape" && tool === "capture" && !e.defaultPrevented && !captureStore.get()) {
        // Esc with no rectangle (the form handles its own Esc) leaves Capture figure.
        chooseTool(lastTextTool.current);
      } else if (
        e.key.toLowerCase() === "c" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.repeat &&
        !isEditable(e.target) &&
        !(e.target instanceof Element && e.target.closest("[role=dialog], [role=menu]")) &&
        pdf
      ) {
        e.preventDefault();
        chooseTool("capture");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [popup, canHighlight, tool, chooseTool, captureStore, pdf]);

  // --- Popups ---------------------------------------------------------------------------------

  const popupFor = (pageNumber: number) => {
    if (!popup) return null;
    if (popup.kind === "selection") {
      const first = popup.selections[0];
      if (!first || first.page !== pageNumber) return null;
      const quote = popup.selections.map((s) => s.quote).join(" ");
      return {
        anchor: firstLine(first.rects),
        label: "Selected text",
        content: (
          <>
            <button
              type="button"
              className={toolClass(true)}
              disabled={saving}
              onClick={() => void highlightSelection(popup.selections, false)}
            >
              <Icon name="highlighter" size={16} />
              Highlight
            </button>
            <button
              type="button"
              className={toolClass(false)}
              disabled={saving}
              onClick={() => void highlightSelection(popup.selections, true)}
            >
              <Icon name="message" size={16} />
              Highlight + note
            </button>
            <button type="button" className={toolClass(false)} onClick={() => void copyQuote(quote, first.page)}>
              <Icon name="copy" size={16} />
              Copy quote · p. {first.page}
            </button>
            <button
              type="button"
              className={toolClass(false)}
              disabled={saving || leaving}
              title="Save as a highlight and insert it into your notes at the cursor"
              onClick={async () => {
                setPopup(null);
                const created = await saveSelections(popup.selections);
                if (created.length) insertIntoNotes(created);
              }}
            >
              <Icon name="import" size={16} />
              Insert into notes
            </button>
          </>
        ),
      };
    }
    const h = highlights.find((x) => x.id === popup.id);
    if (!h || h.page !== pageNumber || !h.rects.length) return null;
    return {
      anchor: firstLine(h.rects),
      label: "Highlight",
      content: (
        <>
          <button
            type="button"
            className={toolClass(false)}
            onClick={() => {
              setPopup(null);
              setEditingNoteId(h.id);
            }}
          >
            <Icon name="message" size={16} />
            {h.note ? "Edit note" : "Add note"}
          </button>
          <button type="button" className={toolClass(false)} onClick={() => void copyQuote(h.quote, h.page)}>
            <Icon name="copy" size={16} />
            Copy quote · p. {h.page}
          </button>
          <button type="button" className={toolClass(false)} disabled={leaving} onClick={() => insertIntoNotes([h])}>
            <Icon name="import" size={16} />
            Insert into notes
          </button>
          <button type="button" className={toolClass(false)} onClick={() => void removeHighlight(h)}>
            <Icon name="trash" size={16} />
            Delete
          </button>
        </>
      ),
    };
  };

  // --- Layout ---------------------------------------------------------------------------------

  if (!pdf) {
    return (
      <div className="flex h-screen flex-col">
        <ViewerBar
          title={data.paper.title}
          backLabel={backLabel}
          page={1}
          pageCount={null}
          scale={null}
          downloadUrl={null}
          onBack={leave}
          onDone={leave}
          onPage={() => {}}
          onZoom={() => {}}
          onFit={() => {}}
        />
        <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-canvas px-6 text-center">
          <Icon name="file" size={32} className="text-fg-3" />
          <h2 className="text-heading">No PDF attached</h2>
          <p className="max-w-[360px] text-body-sm text-fg-3">
            Attach the paper’s PDF from its page to read and highlight it here.
          </p>
          <ButtonLink href={`/papers/${paperId}`} icon="arrow-left" className="mt-2">
            Go to the paper
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <ViewerBar
        title={data.paper.title}
        backLabel={backLabel}
        page={page}
        pageCount={doc?.numPages ?? pdf.pageCount}
        scale={scale}
        downloadUrl={downloadUrl}
        onDownload={download}
        onBack={leave}
        onDone={leave}
        onPage={(n) => handle?.goToPage(n)}
        onZoom={(d) => handle?.zoom(d)}
        onFit={() => handle?.setScale("page-width")}
      />
      <ViewerTools
        tool={tool}
        onTool={chooseTool}
        canHighlight={canHighlight}
        noTextReason={canHighlight ? null : NO_TEXT}
        status={
          saving
            ? "Saving highlight…"
            : captureSaving
              ? "Saving figure…"
              : tool === "capture" && redrawing && capturePage === null
                ? "Drag a new rectangle for the figure. Esc cancels."
                : null
        }
        findOpen={findOpen}
        onToggleFind={() => {
          if (findOpen) handle?.clearFind();
          setFindOpen((open) => !open);
          setFindUpdate(null);
        }}
        find={
          <FindField
            update={findUpdate}
            onFind={(query, options) => {
              if (!query.trim()) {
                handle?.clearFind();
                setFindUpdate(null);
              } else {
                handle?.find(query, options);
              }
            }}
            onClose={() => {
              handle?.clearFind();
              setFindOpen(false);
              setFindUpdate(null);
            }}
          />
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="contents max-[1100px]:hidden">
          <Thumbnails doc={doc} currentPage={page} markedPages={markedPages} onSelect={(n) => handle?.goToPage(n)} />
        </div>
        <PdfCanvas
          url={pdf.url}
          docKey={`${paperId}:${pdf.addedAt ?? ""}`}
          initialPage={initialPage ?? undefined}
          className="flex-1"
          // The PDF's styles switch off text selection and links while capturing (pdf.css).
          tool={tool}
          onReady={onReady}
          onPageChange={setPage}
          onScaleChange={setScale}
          onTextLayerRendered={onTextLayerRendered}
          onFindUpdate={setFindUpdate}
          onDestroy={onDestroy}
          renderOverlay={(pageNumber) => (
            <PageOverlay
              highlights={byPage.get(pageNumber) ?? []}
              activeId={activeId}
              savedMarkerId={savedMarkerId}
              popup={popupFor(pageNumber)}
              regions={regionsByPage.get(pageNumber)}
              showRegions={tool === "capture"}
              emphasizedRegionId={emphasizedId}
              capture={tool === "capture" ? <CaptureDraftRect page={pageNumber} store={captureStore} /> : null}
            />
          )}
        />
        <CaptureForm
          page={tool === "capture" ? capturePage : null}
          store={captureStore}
          container={handle?.container ?? null}
          pageElement={pageElement}
          details={details}
          onDetails={setDetails}
          types={figureTypes}
          onTypesChange={setFigureTypes}
          saving={captureSaving}
          onSave={() => void saveCapture()}
          onCancel={cancelCapture}
          onRedraw={redrawCapture}
        />
        <HighlightsPanel
          paperId={paperId}
          highlights={highlights}
          activeId={activeId}
          newIds={newIds}
          editingNoteId={editingNoteId}
          undo={undo ? { label: "Highlight deleted.", onUndo: () => void undoDelete() } : null}
          onGo={(h) => {
            setPopup(null);
            goToHighlight(h);
          }}
          onInsert={(h) => insertIntoNotes([h])}
          onDelete={(h) => void removeHighlight(h)}
          onEditNote={(h) => setEditingNoteId(h.id)}
          onSaveNote={saveNote}
          onCancelNote={() => setEditingNoteId(null)}
        />
      </div>
    </div>
  );
}
