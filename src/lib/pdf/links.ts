/** Where the full-screen PDF viewer was opened from; Back and Done return there. */
export type ViewerOrigin = "entry" | "editor";

/**
 * Link into the full-screen PDF viewer: /papers/{id}/pdf?page=4&highlight=…&from=editor&find=1.
 * Page chips, highlight cards and "Open to highlight" buttons all use this.
 */
export function viewerHref(
  paperId: string,
  options: { page?: number | null; highlight?: string | null; from?: ViewerOrigin; find?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (options.page) params.set("page", String(options.page));
  if (options.highlight) params.set("highlight", options.highlight);
  if (options.from && options.from !== "entry") params.set("from", options.from);
  if (options.find) params.set("find", "1");
  const query = params.toString();
  return `/papers/${paperId}/pdf${query ? `?${query}` : ""}`;
}

/** Where Back / Done in the viewer go. */
export function viewerReturnHref(paperId: string, from: ViewerOrigin): string {
  return from === "editor" ? `/papers/${paperId}/edit` : `/papers/${paperId}`;
}

export function parseViewerOrigin(value: unknown): ViewerOrigin {
  return value === "editor" ? "editor" : "entry";
}
