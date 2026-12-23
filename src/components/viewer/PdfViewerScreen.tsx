"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { anchorHighlight, createHighlight, deleteHighlight, updateHighlightNote } from "@/app/actions/highlights";
import { getPdfUrls } from "@/app/actions/pdf";
import { toolClass } from "@/components/editor/chrome/ToolButton";
import { Icon } from "@/components/icons/Icon";
import { PdfCanvas, type FindUpdate, type PdfCanvasHandle } from "@/components/pdf/PdfCanvas";
import type { PdfDocument } from "@/components/pdf/pdfjs";
import { ButtonLink } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast";
import type { HighlightInfo } from "@/lib/data/papers";
import type { ViewerData } from "@/lib/data/pdf";
import { viewerReturnHref, type ViewerOrigin } from "@/lib/pdf/links";
import { hitRects, rectsOrigin, type HighlightRect } from "@/lib/pdf/rects";
import { sectionAt } from "@/lib/pdf/text";
import { queueQuote } from "@/lib/pending-insert";
import { HighlightsPanel } from "./HighlightsPanel";
import { PageOverlay } from "./PageOverlay";
import { isTwoColumnPage, locateInPage, pageAtPoint, readSelection, type PageSelection } from "./selection";
import { Thumbnails } from "./Thumbnails";
import { FindField, ViewerBar, ViewerTools, type ViewerTool } from "./ViewerChrome";

type Popup = { kind: "selection"; selections: PageSelection[] } | { kind: "highlight"; id: string };

const NO_TEXT = "This PDF has no selectable text (it may be a scan), so it can’t be highlighted or searched.";
const UNDO_MS = 8000;
/** Signed URLs last an hour; fetch fresh ones for Download after this. */
const URL_MAX_AGE_MS = 50 * 60 * 1000;

/** Bounding box of the first line of a set of rects (where popups anchor). */
function firstLine(rects: HighlightRect[]): HighlightRect {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  return sorted[0] ?? { x: 0.5, y: 0.1, width: 0, height: 0 };
}

/**
 * Full-screen PDF viewer (brief §6.7, design 73:2653): read the paper, highlight passages (with
 * notes), copy or insert quotes into the notes, find text. Highlights save immediately.
 */
export function PdfViewerScreen({
  data,
  from,
  initialPage,
  initialHighlightId,
  openFind,
}: {
  data: ViewerData;
  from: ViewerOrigin;
  initialPage: number | null;
  initialHighlightId: string | null;
  openFind: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const paperId = data.paper.id;
  const pdf = data.pdf;
  const canHighlight = pdf?.textStatus !== "empty";
  const returnHref = viewerReturnHref(paperId, from);
  const backLabel = from === "editor" ? "Back to notes editor" : "Back to paper";

  // Server re-renders (refresh() after each save) bring new props; this screen's state stays the source of truth.
  const [highlights, setHighlights] = useState<HighlightInfo[]>(data.highlights);
  const [tool, setTool] = useState<ViewerTool>(canHighlight ? "highlight" : "select");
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
      if (target) goToHighlight(target);
    },
    [initialHighlightId, goToHighlight],
  );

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && canHighlight) {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === "Escape" && popup) {
        setPopup(null);
        window.getSelection()?.removeAllRanges();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [popup, canHighlight]);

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
        onTool={setTool}
        canHighlight={canHighlight}
        noTextReason={canHighlight ? null : NO_TEXT}
        status={saving ? "Saving highlight…" : null}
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
            />
          )}
        />
        <HighlightsPanel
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
