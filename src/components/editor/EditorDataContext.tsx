"use client";

import { createContext, useContext } from "react";
import type { FigureInfo, HighlightInfo } from "@/lib/data/papers";

/** One of this paper's figures, with a short-lived signed image URL. */
export type EditorFigure = FigureInfo;
/** A saved PDF highlight of this paper. */
export type EditorHighlight = HighlightInfo;

/** Paper data the editor's node views and block actions need. Provided by the editor chrome. */
export type EditorData = {
  paperId: string;
  figures: EditorFigure[];
  highlights: EditorHighlight[];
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
