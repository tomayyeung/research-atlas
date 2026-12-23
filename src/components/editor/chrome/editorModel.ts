import type { EditorFigureData } from "@/lib/data/notes";
import { deriveNotes } from "@/lib/notes/derive";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { NotesDoc, SectionSummary } from "@/lib/notes/schema";
import type { EditorFigure } from "../EditorDataContext";

/** What the outline and the status bar show about the document. */
export type DocInfo = {
  words: number;
  sections: SectionSummary[];
  filled: number;
  hasFootnotes: boolean;
};

export function describeDoc(doc: NotesDoc): DocInfo {
  const derived = deriveNotes(doc);
  return {
    words: derived.wordCount,
    sections: derived.sections,
    filled: derived.sections.filter((s) => s.filled).length,
    hasFootnotes: derived.footnotes.length > 0,
  };
}

/** Canonical JSON of a document, for "did anything change?" comparisons. */
export function docKey(doc: NotesDoc): string {
  return JSON.stringify(normalizeDoc(doc));
}

/** "2541–2558" → "18 pages"; a single page or an article number stays as written. */
export function pagesLabel(pages: string | null): string | null {
  const value = pages?.trim();
  if (!value) return null;
  const range = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(value);
  if (range) {
    const count = Number(range[2]) - Number(range[1]) + 1;
    if (count > 0) return count === 1 ? "1 page" : `${count} pages`;
  }
  return `pp. ${value}`;
}

/** "Lee et al. 2023 · Cell · 18 pages" */
export function paperSubtitle(paper: { citation: string; journal: string | null; pages: string | null }): string {
  return [paper.citation, paper.journal, pagesLabel(paper.pages)].filter(Boolean).join(" · ");
}

/** The server's figure shape → the one the editor's node views use. */
export function toEditorFigure(figure: EditorFigureData): EditorFigure {
  return {
    id: figure.id,
    url: figure.url,
    label: figure.label,
    title: figure.title,
    caption: figure.caption,
    figureType: null,
    sourcePage: figure.page,
  };
}

/** "example.org" → "https://example.org", "a@b.org" → "mailto:a@b.org"; everything else as typed. */
export function normalizeHref(value: string): string {
  const href = value.trim();
  if (!href) return "";
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(href)) return `mailto:${href}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[/#?.]/.test(href) && /^[^\s/]+\.[^\s/]+/.test(href)) {
    return `https://${href}`;
  }
  return href;
}
