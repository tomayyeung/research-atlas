import type { PaperStatus } from "@/lib/domain";
import type { Author, DatePrecision } from "@/lib/format";
import type { NotesDoc } from "@/lib/notes/schema";

/**
 * The export layer: one Exporter per download format (Markdown and PDF now, DOCX later). The
 * route loads an ExportInput once and hands it to the exporter chosen by the URL.
 */

/** The paper's bibliographic and workflow fields, as the export shows them. */
export type ExportPaper = {
  id: string;
  title: string;
  authors: Author[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null;
  publishedPrecision: DatePrecision;
  doi: string | null;
  pmid: string | null;
  arxivId: string | null;
  sourceUrl: string | null;
  status: PaperStatus;
  /** In display order (by tag type, then name). */
  tags: { name: string; type: string }[];
};

/** Image bytes ready to embed: PNG or JPEG only, already scaled down. */
export type ExportImage = { data: Buffer; format: "png" | "jpg"; width: number; height: number };

export type ExportFigure = {
  id: string;
  label: string | null;
  caption: string;
  /** Null when the exporter doesn't need images, or the image couldn't be loaded. */
  image: ExportImage | null;
};

export type PageSize = "A4" | "LETTER";

export type ExportOptions = {
  pageSize: PageSize;
  /** IANA time zone of the viewer ("Europe/London"), for dates printed in the export; UTC when unset. */
  timeZone?: string;
};

export type ExportInput = {
  paper: ExportPaper;
  /** The notes, or an empty document when the paper has none yet. */
  doc: NotesDoc;
  /** The paper's figures by id (figure blocks and findings refer to them). */
  figures: Map<string, ExportFigure>;
  exportedAt: Date;
  options: ExportOptions;
};

export type Exporter = {
  /** URL segment: /papers/[id]/export/[format]. */
  format: string;
  /** Shown in menus: "Markdown", "PDF". */
  label: string;
  /** File extension without the dot. */
  extension: string;
  contentType: string;
  /** Whether render() needs figure image bytes; they're only downloaded when it does. */
  needsImages: boolean;
  /** Why this input can't be exported in this format (e.g. too long), or null. Checked before render(). */
  refuse?(input: ExportInput): string | null;
  render(input: ExportInput): Promise<Uint8Array<ArrayBuffer> | string>;
};
