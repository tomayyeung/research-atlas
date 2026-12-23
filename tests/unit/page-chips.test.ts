/**
 * Page chips link into the PDF viewer only where the caller allows it (the owner's entry page),
 * never by default (shared view, editor preview, History).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatFileSize } from "@/components/paper/fileSize";
import { NotesRenderer, type RenderFigure } from "@/components/notes/NotesRenderer";
import { PageChip } from "@/components/ui/bits";
import { doc, h2, p, pageChip, paperQuote } from "@/lib/notes/builders";
import { viewerHref } from "@/lib/pdf/links";

const notes = doc(h2("Findings"), p("See ", pageChip(4), "."), paperQuote("A quoted sentence.", 7, "Results"));
const render = (pageHref?: (page: number) => string) =>
  renderToStaticMarkup(
    createElement(NotesRenderer, {
      doc: notes,
      footnotes: [],
      ctx: { figures: new Map<string, RenderFigure>(), citation: "Lee et al. 2023", pageHref },
    }),
  );

describe("page chips", () => {
  it("are plain labels without pageHref", () => {
    const html = render();
    expect(html).toContain("p. 4</span>");
    expect(html).not.toContain("<a");
  });

  it("link inline chips and quote chips into the viewer with pageHref", () => {
    const html = render((page) => viewerHref("paper-1", { page }));
    expect(html).toContain('href="/papers/paper-1/pdf?page=4"');
    expect(html).toContain('href="/papers/paper-1/pdf?page=7"');
  });

  it("PageChip renders a link only with href", () => {
    expect(renderToStaticMarkup(createElement(PageChip, { page: 2 }))).toMatch(/^<span/);
    expect(renderToStaticMarkup(createElement(PageChip, { page: 2, href: "/x" }))).toMatch(/^<a[^>]+href="\/x"/);
  });
});

describe("formatFileSize", () => {
  it.each([
    [null, ""],
    [0, ""],
    [500, "1 KB"],
    [820 * 1024, "820 KB"],
    [2.44 * 1024 * 1024, "2.4 MB"],
    [9.96 * 1024 * 1024, "10 MB"],
    [48.2 * 1024 * 1024, "48 MB"],
  ])("%s → %s", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});
