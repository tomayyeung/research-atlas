import { docToMarkdown } from "@/lib/notes/markdown";
import { frontMatter } from "./front-matter";
import { exportDoc } from "./prepare";
import type { ExportInput, Exporter } from "./types";

/** "# Title", escaped by the notes dialect's own heading writer (so `*`, `[`, `#`… stay literal). */
export function markdownTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim() || "Untitled paper";
  const heading = docToMarkdown({
    type: "doc",
    content: [{ type: "heading", attrs: { level: 2, id: "title" }, content: [{ type: "text", text: clean }] }],
  });
  return heading.replace(/^##/, "#");
}

/** YAML front matter, the paper title as a level-1 heading, then the notes in the notes dialect. */
export function renderMarkdown(input: ExportInput): string {
  const body = docToMarkdown(exportDoc(input.doc, input.paper));
  const parts = [frontMatter(input.paper, input.exportedAt), markdownTitle(input.paper.title)];
  if (body.trim()) parts.push(body);
  return parts.join("\n");
}

export const markdownExporter: Exporter = {
  format: "md",
  label: "Markdown",
  extension: "md",
  contentType: "text/markdown; charset=utf-8",
  needsImages: false,
  render: async (input) => renderMarkdown(input),
};
