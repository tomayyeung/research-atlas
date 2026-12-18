import type { ExportFigure } from "../types";

/** What blocks need besides their own node while rendering the PDF. */
export type PdfContext = {
  figures: Map<string, ExportFigure>;
  /** Footnote id → its number (document order). */
  footnotes: Map<string, number>;
  /** Heading ids in the document: `#id` links to them become links inside the PDF. */
  anchors: Set<string>;
  /** "Lee et al. 2023", shown after the section of quotes from the paper. */
  citation: string;
  /** Width (pt) available to top-level blocks. */
  contentWidth: number;
};

/** PDF destination for the n-th footnote in the list at the end. */
export const footnoteAnchor = (n: number) => `footnote-${n}`;
