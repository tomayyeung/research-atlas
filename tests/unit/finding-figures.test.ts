/**
 * A finding's linked figures are real links (brief §6.2, §6.4): in the rendered notes, to the
 * figure's block when it's in the notes, else to the Figures page where the view allows it; in the
 * Library's detail panel, to the Figures page, named by label or else by heading.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NotesRenderer, writtenAutoSections, type RenderFigure } from "@/components/notes/NotesRenderer";
import { doc, figure, finding, footnote, h2, p } from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => Promise.reject(new Error("not in unit tests")) }));

const { findingSummaries } = await import("@/lib/data/papers");

const figures = new Map<string, RenderFigure>([
  ["fig-shown", { url: null, label: "Fig 2B", caption: "Parkin recruitment" }],
  ["fig-elsewhere", { url: null, label: "Fig 4C", caption: "Rescue" }],
  ["fig-unlabelled", { url: null, label: null, caption: "Mitophagy in neurons" }],
]);

const render = (
  notes: NotesDoc,
  extra: { figureHref?: (id: string) => string; pageHref?: (n: number) => string } = {},
) =>
  renderToStaticMarkup(
    createElement(NotesRenderer, {
      doc: notes,
      footnotes: notes.content.flatMap((n) =>
        n.type === "paragraph" ? (n.content ?? []).flatMap((c) => (c.type === "footnote" ? [c.attrs] : [])) : [],
      ),
      ctx: { figures, citation: "Lee et al. 2023", ...extra },
    }),
  );

describe("finding figure references in the notes", () => {
  const shown = figure("fig-shown", "Parkin recruitment");
  const notes = doc(
    h2("Key findings"),
    finding("F1", "Regulators", ["Knockout cuts recruitment"], ["fig-shown", "fig-elsewhere", "fig-unlabelled"]),
    h2("Figures & images"),
    shown,
  );

  it("link to the figure's block when it's in the notes", () => {
    const html = render(notes);
    expect(html).toContain(`<a href="#${shown.attrs.id}" title="Show Fig 2B in these notes"`);
    expect(html).toContain(`id="${shown.attrs.id}"`);
  });

  it("are named without a link (or link styling) when the view gives no Figures link", () => {
    const html = render(notes);
    expect(html).not.toContain("/figures");
    expect(html).toContain(", Fig 4C, ");
    expect(html).toContain(", Mitophagy in neurons).");
    expect(html).not.toMatch(/<span[^>]*text-link/);
  });

  it("link to the Figures page when the view allows it and the figure isn't in the notes", () => {
    const html = render(notes, { figureHref: (id) => `/figures?figure=${id}` });
    expect(html).toMatch(
      /<a title="Open Fig 4C on the Figures page"[^>]*href="\/figures\?figure=fig-elsewhere">Fig 4C<\/a>/,
    );
    expect(html).toContain('href="/figures?figure=fig-unlabelled"');
    // The figure in the notes still links to its block.
    expect(html).toContain(`href="#${shown.attrs.id}"`);
    expect(html).not.toContain('href="/figures?figure=fig-shown"');
  });

  it("link to the first block when a figure appears twice, and list a figure once", () => {
    const again = figure("fig-shown", "Again");
    const html = render(
      doc(h2("Key findings"), finding("F1", "", ["Text"], ["fig-shown", "fig-shown"]), h2("Figures"), shown, again),
    );
    expect(html.match(/title="Show Fig 2B in these notes"/g)).toHaveLength(1);
    expect(html).toContain(`href="#${shown.attrs.id}"`);
  });

  it("skip figures that no longer exist", () => {
    const html = render(doc(h2("Key findings"), finding("F1", "", ["Text"], ["fig-deleted"])));
    expect(html).not.toContain("(");
  });
});

describe("footnote page references", () => {
  const notes = doc(h2("Notes"), p("A claim", footnote("Source", 4)));

  it("are plain text without a PDF link", () => {
    const html = render(notes);
    expect(html).toContain("(p. 4).");
    expect(html).not.toMatch(/<span[^>]*text-link[^>]*>p\. 4/);
  });

  it("link to the footnote and back, each target clear of the sticky header", () => {
    const html = render(notes);
    const [id] = /id="fnref-([^"]+)"/.exec(html)!.slice(1);
    expect(html).toMatch(
      new RegExp(`<sup id="fnref-${id}" class="scroll-mt-16"><a href="#fn-${id}" aria-label="Footnote 1"`),
    );
    expect(html).toMatch(new RegExp(`<li id="fn-${id}" class="scroll-mt-16">`));
    expect(html).toContain(`<a href="#fnref-${id}" aria-label="Back to text"`);
  });

  it("link into the viewer with pageHref", () => {
    expect(render(notes, { pageHref: (page) => `/papers/x/pdf?page=${page}` })).toContain(
      'href="/papers/x/pdf?page=4"',
    );
  });
});

describe("writtenAutoSections", () => {
  it("lists the auto sections with something written under them, as the renderer shows them", () => {
    const details = h2("Paper details", "paper_details");
    const tags = h2("Tags", "tags");
    const notes = doc(details, p(), h2("Methods"), p("Text"), tags, p("Also see the lab's wiki"), p());
    expect([...writtenAutoSections(notes.content)]).toEqual([tags.attrs.id]);
    const html = render(notes);
    expect(html).not.toContain(`id="${details.attrs.id}"`);
    expect(html).toContain(`id="${tags.attrs.id}"`);
  });
});

describe("findingSummaries", () => {
  const fig = (id: string, label: string | null, title: string, caption = "", created_at = "2026-01-01T00:00:00Z") => ({
    id,
    label,
    title,
    caption,
    created_at,
  });

  it("orders findings F1…Fn and carries each linked figure's id, name and title", () => {
    const [f1, f2] = findingSummaries([
      { id: "b", label: "F2", summary: "Second", position: 1, figures: [] },
      {
        id: "a",
        label: "F1",
        summary: "First",
        position: 0,
        figures: [fig("x", " Fig 2B ", " PINK1 on mitochondria ")],
      },
    ]);
    expect(f1).toEqual({
      id: "a",
      label: "F1",
      summary: "First",
      figures: [{ id: "x", name: "Fig 2B", title: "PINK1 on mitochondria" }],
    });
    expect(f2!.figures).toEqual([]);
  });

  it("keeps figures without a label, named by their heading", () => {
    const [f] = findingSummaries([
      {
        id: "a",
        label: "F1",
        summary: "",
        position: 0,
        figures: [
          fig("untitled", null, "", ""),
          fig("caption", "", "", "Mitophagy flux in neurons. Bars show means."),
          fig("titled", null, "Niche map"),
          fig("fig10", "Fig 10", ""),
          fig("fig2", "Fig 2", ""),
        ],
      },
    ]);
    expect(f!.figures.map((x) => x.name)).toEqual([
      "Fig 2",
      "Fig 10",
      "Untitled figure",
      "Mitophagy flux in neurons.",
      "Niche map",
    ]);
  });
});
