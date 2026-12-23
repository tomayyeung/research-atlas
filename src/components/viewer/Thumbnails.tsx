"use client";

import clsx from "clsx";
import { memo, useEffect, useRef, useState } from "react";
import type { PdfDocument } from "@/components/pdf/pdfjs";

const THUMB_WIDTH = 96;

/** One page thumbnail, rendered the first time it scrolls into view. */
const Thumb = memo(function Thumb({
  doc,
  page,
  current,
  marked,
  onSelect,
}: {
  doc: PdfDocument;
  page: number;
  current: boolean;
  marked: boolean;
  onSelect: (page: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [height, setHeight] = useState(124);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    (async () => {
      // The document can be torn down while this runs (page hidden): give up quietly.
      const pdfPage = await doc.getPage(page).catch(() => null);
      if (cancelled || !pdfPage) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      const viewport = pdfPage.getViewport({ scale: (THUMB_WIDTH / base.width) * ratio });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      setHeight(Math.round(viewport.height / ratio));
      task = pdfPage.render({ canvas, viewport });
      await task.promise.catch(() => {});
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, visible]);

  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: "nearest" });
  }, [current]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onSelect(page)}
      aria-label={`Page ${page}${marked ? ", has highlights" : ""}`}
      aria-current={current ? "page" : undefined}
      className="group flex shrink-0 flex-col items-center gap-1 outline-none"
    >
      <span
        className={clsx(
          "flex bg-surface p-0.5",
          current ? "border-2 border-neutral-strong" : "border border-line group-hover:border-line-strong",
          "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-sel-line",
        )}
      >
        <canvas ref={canvasRef} style={{ width: THUMB_WIDTH, height }} className="block bg-white" aria-hidden />
      </span>
      <span className="flex items-center gap-1">
        <span className={clsx("font-mono text-mono-sm", current ? "text-fg" : "text-fg-3")}>{page}</span>
        {marked && <span aria-hidden className="h-1 w-2 bg-hl-bar" />}
      </span>
    </button>
  );
});

/** Left rail of page thumbnails (design 73:2755); a bar marks pages with highlights. */
export function Thumbnails({
  doc,
  currentPage,
  markedPages,
  onSelect,
}: {
  doc: PdfDocument | null;
  currentPage: number;
  markedPages: Set<number>;
  onSelect: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Page thumbnails"
      className="flex w-[150px] shrink-0 flex-col items-center gap-3 overflow-y-auto border-r border-line bg-surface px-4 py-3.5"
    >
      {doc
        ? Array.from({ length: doc.numPages }, (_, i) => i + 1).map((page) => (
            <Thumb
              key={page}
              doc={doc}
              page={page}
              current={page === currentPage}
              marked={markedPages.has(page)}
              onSelect={onSelect}
            />
          ))
        : null}
    </nav>
  );
}
