"use client";

import "./pdf.css";

import clsx from "clsx";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons/Icon";
import {
  loadPdfjs,
  openPdf,
  pdfErrorMessage,
  type PdfDocument,
  type PdfEventBus,
  type PdfLoadingTask,
  type PdfViewerInstance,
} from "./pdfjs";

export type ScaleValue = number | "auto" | "page-width" | "page-fit";

/** Horizontal canvas margin either side of the page at fit-to-width. */
const PAGE_GUTTER = 32;
/** "auto" fits the width but doesn't go beyond this (PDF.js uses the same cap). */
const MAX_AUTO_SCALE = 1.25;

/** Zoom steps for the − / + buttons. */
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

export type FindStatus = "found" | "not_found" | "wrapped" | "pending";
export type FindUpdate = { current: number; total: number; status: FindStatus };

/** Imperative API of a loaded PDF, passed to `onReady`. */
export type PdfCanvasHandle = {
  doc: PdfDocument;
  viewer: PdfViewerInstance;
  eventBus: PdfEventBus;
  pageCount: number;
  /** Scroll to a page; `y` (0..1 from the top of the page) scrolls to that spot instead of the page top. */
  goToPage(page: number, options?: { y?: number }): void;
  setScale(value: ScaleValue): void;
  /** Step to the next zoom level up (1) or down (-1). */
  zoom(direction: 1 | -1): void;
  /** Find text (highlights all matches and scrolls to the current one). */
  find(query: string, options?: { previous?: boolean; again?: boolean }): void;
  clearFind(): void;
  /** The page's element (contains the canvas and text layer), or null while the page isn't set up. */
  pageElement(page: number): HTMLElement | null;
  /** The scrolling element. */
  container: HTMLDivElement;
};

/**
 * A PDF rendered with PDF.js's viewer: continuous pages, rendered lazily as they scroll into view,
 * with an optional text layer (for selection and Find). `renderOverlay` draws React content on top
 * of each rendered page (highlights, popups), positioned in page coordinates.
 *
 * Sizing: the root is `position: relative` and the scrolling area fills it, so give it a height
 * (`flex-1` in a flex column, or `h-full` in a sized wrapper); `absolute inset-0` collapses it.
 */
export function PdfCanvas({
  url,
  docKey,
  textLayer = true,
  initialPage,
  initialScale = "auto",
  className,
  tool,
  onReady,
  onPageChange,
  onScaleChange,
  onTextLayerRendered,
  onFindUpdate,
  onDestroy,
  renderOverlay,
}: {
  /** Signed URL of the PDF. */
  url: string;
  /** The document's identity: changing it reloads; a fresh signed URL for the same file doesn't. */
  docKey: string;
  textLayer?: boolean;
  initialPage?: number;
  initialScale?: ScaleValue;
  className?: string;
  /** The viewer's current tool, set as `data-tool` on the scrolling element (pdf.css styles by it). */
  tool?: string;
  onReady?: (handle: PdfCanvasHandle) => void;
  onPageChange?: (page: number) => void;
  onScaleChange?: (scale: number) => void;
  onTextLayerRendered?: (page: number) => void;
  onFindUpdate?: (update: FindUpdate) => void;
  /** The document was torn down (unmount, or the page hidden by Next); drop any handle you kept. */
  onDestroy?: () => void;
  renderOverlay?: (page: number) => ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ status: "loading" | "ready" } | { status: "error"; message: string }>({
    status: "loading",
  });
  const [hosts, setHosts] = useState<Record<number, HTMLDivElement>>({});

  // Latest props for the long-lived PDF.js event handlers.
  const latest = useRef({
    url,
    initialPage,
    initialScale,
    onReady,
    onPageChange,
    onScaleChange,
    onTextLayerRendered,
    onFindUpdate,
    onDestroy,
  });
  useEffect(() => {
    latest.current = {
      url,
      initialPage,
      initialScale,
      onReady,
      onPageChange,
      onScaleChange,
      onTextLayerRendered,
      onFindUpdate,
      onDestroy,
    };
  });

  useEffect(() => {
    const container = containerRef.current;
    const viewerEl = viewerRef.current;
    if (!container || !viewerEl) return;
    let cancelled = false;
    let task: PdfLoadingTask | null = null;
    let viewer: PdfViewerInstance | null = null;
    let links: { setDocument(doc: null, baseUrl?: null): void } | null = null;
    // Detaches the viewer's scroll/resize listeners when this effect is cleaned up.
    const abort = new AbortController();
    const overlayHosts = new Map<number, HTMLDivElement>();
    setState({ status: "loading" });
    setHosts({});

    const attachOverlay = (pageNumber: number, pageDiv: HTMLElement) => {
      let host = overlayHosts.get(pageNumber);
      if (!host) {
        host = document.createElement("div");
        host.className = "ra-page-overlay";
        host.dataset.page = String(pageNumber);
        overlayHosts.set(pageNumber, host);
        const created = host;
        setHosts((prev) => ({ ...prev, [pageNumber]: created }));
      }
      // PDF.js clears unknown children when it re-renders a page; put the overlay back on top.
      if (host.parentElement !== pageDiv || pageDiv.lastElementChild !== host) pageDiv.appendChild(host);
    };

    (async () => {
      try {
        const { lib, viewer: V } = await loadPdfjs();
        if (cancelled) return;
        const eventBus = new V.EventBus();
        const linkService = new V.PDFLinkService({
          eventBus,
          externalLinkTarget: V.LinkTarget.BLANK,
          externalLinkRel: "noopener noreferrer nofollow",
        });
        const findController = textLayer ? new V.PDFFindController({ eventBus, linkService }) : undefined;
        viewer = new V.PDFViewer({
          container,
          viewer: viewerEl,
          eventBus,
          linkService,
          findController,
          textLayerMode: textLayer ? 1 : 0,
          annotationMode: lib.AnnotationMode.ENABLE,
          removePageBorders: true,
          // Native text selection (styled in pdf.css) rather than PDF.js drawing it on the canvas.
          enableSelectionRendering: false,
          // Supported by PDFViewer (removes its listeners on abort) but missing from its typings.
          ...({ abortSignal: abort.signal } as object),
        });
        linkService.setViewer(viewer);
        links = linkService as unknown as { setDocument(doc: null, baseUrl?: null): void };

        task = await openPdf(latest.current.url);
        const doc = await task.promise;
        if (cancelled) return;

        const pdfViewer = viewer;
        const pageView = (n: number) => pdfViewer.getPageView(n - 1) as { div: HTMLElement } | undefined;

        /** Like PDF.js's page-width / auto, but leaving a margin of canvas around the page. */
        const applyScale = (value: ScaleValue) => {
          if (value !== "auto" && value !== "page-width") {
            pdfViewer.currentScaleValue = String(value);
            return;
          }
          pdfViewer.currentScaleValue = "page-width";
          const fit =
            pdfViewer.currentScale * Math.max(0.2, (container.clientWidth - 2 * PAGE_GUTTER) / container.clientWidth);
          pdfViewer.currentScale = value === "auto" ? Math.min(MAX_AUTO_SCALE, fit) : fit;
        };

        eventBus.on("pagesinit", () => {
          if (cancelled) return;
          applyScale(latest.current.initialScale);
          const start = latest.current.initialPage;
          if (start && start >= 1 && start <= doc.numPages) pdfViewer.currentPageNumber = start;
          setState({ status: "ready" });

          const handle: PdfCanvasHandle = {
            doc,
            viewer: pdfViewer,
            eventBus,
            pageCount: doc.numPages,
            container,
            goToPage(page, options) {
              const n = Math.min(Math.max(1, Math.round(page)), doc.numPages);
              const div = pageView(n)?.div;
              if (options?.y !== undefined && div) {
                container.scrollTo({ top: Math.max(0, div.offsetTop + options.y * div.clientHeight - 96) });
              } else {
                pdfViewer.currentPageNumber = n;
              }
            },
            setScale(value) {
              applyScale(value);
            },
            zoom(direction) {
              const current = pdfViewer.currentScale;
              const next =
                direction > 0
                  ? ZOOM_STEPS.find((s) => s > current + 0.001)
                  : [...ZOOM_STEPS].reverse().find((s) => s < current - 0.001);
              // Already at the smallest / largest step: stay put.
              if (next !== undefined) pdfViewer.currentScale = next;
            },
            find(query, options) {
              eventBus.dispatch("find", {
                source: null,
                type: options?.again ? "again" : "",
                query,
                caseSensitive: false,
                entireWord: false,
                highlightAll: true,
                findPrevious: Boolean(options?.previous),
                matchDiacritics: false,
              });
            },
            clearFind() {
              eventBus.dispatch("findbarclose", { source: null });
            },
            pageElement(page) {
              return pageView(page)?.div ?? null;
            },
          };
          latest.current.onReady?.(handle);
        });
        eventBus.on("pagechanging", (e: { pageNumber: number }) => latest.current.onPageChange?.(e.pageNumber));
        eventBus.on("scalechanging", (e: { scale: number }) => latest.current.onScaleChange?.(e.scale));
        eventBus.on("pagerendered", (e: { pageNumber: number; source: { div: HTMLElement } }) =>
          attachOverlay(e.pageNumber, e.source.div),
        );
        eventBus.on("textlayerrendered", (e: { pageNumber: number; source: { div: HTMLElement } }) => {
          attachOverlay(e.pageNumber, e.source.div);
          latest.current.onTextLayerRendered?.(e.pageNumber);
        });
        const findUpdate = (e: { state?: number; matchesCount?: { current: number; total: number } }) => {
          const status: FindStatus =
            e.state === V.FindState.NOT_FOUND
              ? "not_found"
              : e.state === V.FindState.WRAPPED
                ? "wrapped"
                : e.state === V.FindState.PENDING
                  ? "pending"
                  : "found";
          latest.current.onFindUpdate?.({
            current: e.matchesCount?.current ?? 0,
            total: e.matchesCount?.total ?? 0,
            status,
          });
        };
        eventBus.on("updatefindmatchescount", findUpdate);
        eventBus.on("updatefindcontrolstate", findUpdate);

        pdfViewer.setDocument(doc);
        linkService.setDocument(doc, null);
      } catch (err) {
        if (cancelled) return;
        console.error("PdfCanvas", err);
        setState({ status: "error", message: pdfErrorMessage(err) });
      }
    })();

    return () => {
      cancelled = true;
      // Next hides pages it keeps for back/forward instead of unmounting them: release everything
      // (rendered canvases, listeners, the document and its worker) so a re-show starts clean.
      viewer?.setDocument(null as unknown as PdfDocument);
      links?.setDocument(null, null);
      abort.abort();
      void task?.destroy();
      for (const host of overlayHosts.values()) host.remove();
      latest.current.onDestroy?.();
    };
    // Reload only when the document changes (docKey), not when its signed URL is re-issued; the URL
    // is read from `latest`.
  }, [docKey, textLayer]);

  return (
    <div className={clsx("relative min-h-0 bg-canvas", className)}>
      {/* PDF.js's viewer styles, served from /pdfjs (see scripts/copy-pdfjs-assets.mjs). React hoists
          and de-duplicates this stylesheet; importing the CSS from pdfjs-dist isn't possible because
          the package is a server external. React suspends until a new stylesheet has loaded: its own
          boundary keeps that wait here, instead of hiding the nearest page-level boundary (the whole
          entry page went blank for a moment when the preview appeared). PDF.js itself takes longer
          to load than this file, so pages never render unstyled. */}
      <Suspense fallback={null}>
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/pdfjs/pdf_viewer.css" precedence="low" />
      </Suspense>
      <div
        ref={containerRef}
        className="ra-pdf-container absolute inset-0 overflow-auto"
        tabIndex={-1}
        data-tool={tool}
      >
        <div ref={viewerRef} className="pdfViewer" />
      </div>
      {state.status === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" role="status">
          <span className="text-body-sm text-fg-3">Loading PDF…</span>
        </div>
      )}
      {state.status === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center" role="alert">
          <Icon name="file" size={32} className="text-fg-3" />
          <p className="max-w-[320px] text-body-sm text-fg-2">{state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-1 text-body-sm text-link hover:underline"
          >
            Reload the page
          </button>
        </div>
      )}
      {renderOverlay &&
        Object.entries(hosts).map(([page, host]) => createPortal(renderOverlay(Number(page)), host, `overlay-${page}`))}
    </div>
  );
}
