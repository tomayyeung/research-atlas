/** Where the full-screen PDF viewer was opened from; Back and Done return there. */
export type ViewerOrigin = "entry" | "editor" | "figures";

/** A viewer tool to start in ("capture": Capture figure, from the Figures page's "Capture from PDF"). */
export type ViewerTool = "capture";

/**
 * Link into the full-screen PDF viewer:
 * /papers/{id}/pdf?page=4&highlight=…&figure=…&tool=capture&from=editor&find=1.
 * Page chips, highlight cards, "Open to highlight", "Show in PDF" and "Capture from PDF" use this.
 */
export function viewerHref(
  paperId: string,
  options: {
    page?: number | null;
    highlight?: string | null;
    /** A captured figure to show (the viewer outlines its region on its page). */
    figure?: string | null;
    tool?: ViewerTool;
    from?: ViewerOrigin;
    find?: boolean;
  } = {},
): string {
  const params = new URLSearchParams();
  if (options.page) params.set("page", String(options.page));
  if (options.highlight) params.set("highlight", options.highlight);
  if (options.figure) params.set("figure", options.figure);
  if (options.tool) params.set("tool", options.tool);
  if (options.from && options.from !== "entry") params.set("from", options.from);
  if (options.find) params.set("find", "1");
  const query = params.toString();
  return `/papers/${paperId}/pdf${query ? `?${query}` : ""}`;
}

/**
 * Where Back / Done in the viewer go. From the Figures page: back to it, with the figure that was
 * shown (or the paper's figures) selected.
 */
export function viewerReturnHref(paperId: string, from: ViewerOrigin, figureId?: string | null): string {
  if (from === "editor") return `/papers/${paperId}/edit`;
  if (from === "figures") return figureId ? `/figures?figure=${figureId}` : `/figures?paper=${paperId}`;
  return `/papers/${paperId}`;
}

export function parseViewerOrigin(value: unknown): ViewerOrigin {
  return value === "editor" || value === "figures" ? value : "entry";
}

export function parseViewerTool(value: unknown): ViewerTool | null {
  return value === "capture" ? "capture" : null;
}
