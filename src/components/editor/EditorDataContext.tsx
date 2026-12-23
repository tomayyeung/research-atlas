"use client";

import { createContext, useContext } from "react";
import type { FigureInfo, HighlightInfo, PdfInfo } from "@/lib/data/papers";

/** One of this paper's figures, with a short-lived signed image URL. */
export type EditorFigure = FigureInfo;
/** A saved PDF highlight of this paper. */
export type EditorHighlight = HighlightInfo;
/** Where to open the PDF viewer: a page, or a saved highlight (on its page). */
export type PdfTarget = { page?: number | null; highlight?: string | null };

/** Paper data the editor's node views and block actions need. Provided by the editor chrome. */
export type EditorData = {
  paperId: string;
  figures: EditorFigure[];
  highlights: EditorHighlight[];
  /** The paper's PDF, or null when none is attached. */
  pdf: PdfInfo | null;
  /**
   * Open the full-screen PDF viewer (Back / Done there return to the editor). Saves first, through
   * the editor's leave path, so nothing typed is lost; does nothing without a PDF.
   */
  openPdf(target?: PdfTarget): void;
  /** Upload an image as a new figure of this paper (also appears in Figures). Rejects with a user-facing message. */
  uploadFigure(file: File): Promise<EditorFigure>;
  /** Re-fetch figures (e.g. to re-sign expired image URLs). */
  refreshFigures(): Promise<void>;
};

const EditorDataContext = createContext<EditorData | null>(null);

export const EditorDataProvider = EditorDataContext.Provider;

export function useEditorData(): EditorData {
  const data = useContext(EditorDataContext);
  if (!data) throw new Error("useEditorData must be used inside <EditorDataProvider>");
  return data;
}

export function useEditorFigure(figureId: string | null | undefined): EditorFigure | undefined {
  const { figures } = useEditorData();
  return figureId ? figures.find((f) => f.id === figureId) : undefined;
}

/** Accepted image types for figure uploads (matches the server-side validation). */
export const FIGURE_ACCEPT = "image/png,image/jpeg,image/webp,image/tiff";
