import clsx from "clsx";
import { figureOwners, ownedFigureIds } from "@/lib/figures/link";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { CheckboxMark, PageChip } from "@/components/ui/bits";
import { CoverImage } from "@/components/ui/CoverImage";
import { eachBlock, inlineText } from "@/lib/notes/derive";
import { docFigureCaptions, figureName } from "./figureName";
import { NotesAnchor } from "./NotesAnchor";
import {
  isSectionHeading,
  type AutoSection,
  type BlockNode,
  type HeadingNode,
  type FigureNode,
  type FindingNode,
  type InlineNode,
  type Mark,
  type NotesDoc,
} from "@/lib/notes/schema";

/**
 * Read-only renderer for notes documents (entry page, and later the shared view). Renders the
 * Tiptap JSON directly to React elements: no HTML strings, and only http(s)/mailto links.
 */

export type RenderFigure = { url: string | null; label: string | null; caption: string };

export type RenderContext = {
  figures: Map<string, RenderFigure>;
  /** "Lee et al. 2023": shown after the section on quotes from the paper. */
  citation: string;
  /** Called for "Add limitations" links on empty sections; omitted in read-only views. */
  emptySectionHint?: (title: string) => ReactNode;
  /**
   * The generated part of an auto section (Paper details, Tags), for views that have the paper's
   * fields. Without it, a one-line note points to the entry header instead.
   */
  autoSection?: (section: AutoSection) => ReactNode;
  /** Figure names (label, caption excerpt or "Figure N") by figure id; NotesRenderer fills this in. */
  figureNames?: Map<string, string>;
  /** The block id of each figure's first appearance in these notes, by figure id; NotesRenderer fills this in. */
  figureAnchors?: Map<string, string>;
  /** Figure id → the finding that owns it (see figureOwners). */
  figureOwners?: Map<string, string>;
  /**
   * Where a finding's linked figure links when it isn't shown in these notes (the owner's Figures
   * page). Omitted, such figures are named without a link: views that must stay in place or never
   * reach the owner's library (shared links, the editor's preview) leave it out. Figures shown in
   * the notes always link to their block here.
   */
  figureHref?: (figureId: string) => string;
  /**
   * Where a page chip links (the owner's PDF viewer). Omitted, chips are plain labels: views that
   * must never reach the PDF (shared links, previews) leave it out.
   */
  pageHref?: (page: number) => string;
};

type FootnoteIndex = Map<string, number>;

function safeHref(href: string): string | null {
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function applyMark(mark: Mark, child: ReactNode, key: number): ReactNode {
  switch (mark.type) {
    case "bold":
      return (
        <strong key={key} className="font-semibold">
          {child}
        </strong>
      );
    case "italic":
      return <em key={key}>{child}</em>;
    case "underline":
      return <u key={key}>{child}</u>;
    case "strike":
      return <s key={key}>{child}</s>;
    case "code":
      return <code key={key}>{child}</code>;
    case "highlight":
      return <mark key={key}>{child}</mark>;
    case "link": {
      const href = safeHref(mark.attrs.href);
      return href ? (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer">
          {child}
        </a>
      ) : (
        child
      );
    }
    case "comment":
      // Comments are the owner's private notes-to-self (M5); the anchored text renders as-is.
      return child;
  }
}

function Inline({
  content,
  footnotes,
  pageHref,
}: {
  content: InlineNode[] | undefined;
  footnotes: FootnoteIndex;
  pageHref?: (page: number) => string;
}) {
  if (!content?.length) return null;
  return (
    <>
      {content.map((node, i) => {
        switch (node.type) {
          case "text": {
            let el: ReactNode = node.text;
            // Apply code first so bold/italic wrap it, matching Tiptap's output order.
            const marks = [...(node.marks ?? [])].sort((a, b) => (a.type === "code" ? -1 : b.type === "code" ? 1 : 0));
            marks.forEach((m, k) => (el = applyMark(m, el, k)));
            return <Fragment key={i}>{el}</Fragment>;
          }
          case "hardBreak":
            return <br key={i} />;
          case "pageChip":
            return <PageChip key={i} page={node.attrs.page} href={pageHref?.(node.attrs.page)} className="mx-0.5" />;
          case "footnote": {
            const n = footnotes.get(node.attrs.id);
            return (
              <sup key={i} id={`fnref-${node.attrs.id}`} className="scroll-mt-16">
                <NotesAnchor target={`fn-${node.attrs.id}`} aria-label={`Footnote ${n}`} className="text-link">
                  {n}
                </NotesAnchor>
              </sup>
            );
          }
        }
      })}
    </>
  );
}

function ListMarker({ children }: { children: ReactNode }) {
  return <span className="w-4 shrink-0 text-fg-2 select-none">{children}</span>;
}

function FigureBlock({ node, ctx }: { node: FigureNode; ctx: RenderContext }) {
  const figure = node.attrs.figureId ? ctx.figures.get(node.attrs.figureId) : undefined;
  const label = figure?.label;
  const caption = node.attrs.caption || figure?.caption || "";
  return (
    <figure
      // Anchor for links to this block (/papers/{id}#{nodeId}, "Used in notes" on the Figures page).
      id={node.attrs.id}
      data-block-anchor=""
      className={clsx(
        "flex scroll-mt-16 flex-col gap-1.5",
        node.attrs.width === "half" && "w-1/2",
        node.attrs.width === "wide" && "w-3/4",
      )}
    >
      <div className="h-[250px] w-full overflow-hidden border border-line bg-surface">
        <CoverImage
          url={figure?.url}
          alt={[label, caption].filter(Boolean).join(" — ") || "Figure"}
          fit="contain"
          className="size-full"
        />
      </div>
      <figcaption className="flex items-start gap-2 text-body-sm text-fg-2">
        <span className="min-w-0 flex-1">
          {label && <strong className="font-semibold">{label}</strong>}
          {label && caption && " — "}
          {caption}
        </span>
        {node.attrs.page && <PageChip page={node.attrs.page} href={ctx.pageHref?.(node.attrs.page)} />}
      </figcaption>
    </figure>
  );
}

/** Link classes for references inside the notes (figure names on findings, footnote pages). */
const refLink = "text-link underline underline-offset-2 hover:decoration-2";

/**
 * A finding's linked figure: a link to the figure's block when it's in these notes (it scrolls
 * there and briefly emphasizes it), else to `figureHref` (the Figures page), else its name.
 */
function FigureRef({ figureId, name, ctx }: { figureId: string; name: string; ctx: RenderContext }) {
  const anchor = ctx.figureAnchors?.get(figureId);
  if (anchor) {
    return (
      <NotesAnchor target={anchor} emphasize title={`Show ${name} in these notes`} className={refLink}>
        {name}
      </NotesAnchor>
    );
  }
  const href = ctx.figureHref?.(figureId);
  if (href) {
    return (
      <Link href={href} title={`Open ${name} on the Figures page`} className={refLink}>
        {name}
      </Link>
    );
  }
  return <>{name}</>;
}

function FindingItem({ node, ctx, footnotes }: { node: FindingNode; ctx: RenderContext; footnotes: FootnoteIndex }) {
  const title = node.attrs.title.trim();
  const lead = `${node.attrs.label}${title ? ` · ${title}` : ""}${title && !/[.!?:]$/.test(title) ? "." : ""}`;
  const linked = (
    ctx.figureOwners ? ownedFigureIds(node, ctx.figureOwners) : [...new Set(node.attrs.figureIds)]
  ).flatMap((id) => {
    const name = ctx.figureNames?.get(id) ?? ctx.figures.get(id)?.label;
    return name ? [{ id, name }] : [];
  });
  return (
    <>
      <strong className="font-semibold">{lead}</strong>{" "}
      <Inline content={node.content} footnotes={footnotes} pageHref={ctx.pageHref} />
      {linked.length > 0 && (
        <>
          {" ("}
          {linked.map(({ id, name }, i) => (
            <Fragment key={id}>
              {i > 0 && ", "}
              <FigureRef figureId={id} name={name} ctx={ctx} />
            </Fragment>
          ))}
          {")"}
        </>
      )}
      {linked.length > 0 && !/[.!?]$/.test(inlineText(node.content)) ? "." : ""}
    </>
  );
}

function Block({ node, ctx, footnotes }: { node: BlockNode; ctx: RenderContext; footnotes: FootnoteIndex }): ReactNode {
  switch (node.type) {
    case "heading":
      return node.attrs.level === 2 ? (
        <h2 id={node.attrs.id}>
          <Inline content={node.content} footnotes={footnotes} pageHref={ctx.pageHref} />
        </h2>
      ) : (
        <h3 id={node.attrs.id}>
          <Inline content={node.content} footnotes={footnotes} pageHref={ctx.pageHref} />
        </h3>
      );
    case "paragraph":
      return node.content?.length ? (
        <p>
          <Inline content={node.content} footnotes={footnotes} pageHref={ctx.pageHref} />
        </p>
      ) : null;
    case "bulletList":
    case "orderedList": {
      const start = node.type === "orderedList" ? (node.attrs?.start ?? 1) : 1;
      const Tag = node.type === "orderedList" ? "ol" : "ul";
      return (
        <Tag className="flex flex-col gap-[5px]">
          {node.content.map((item, i) => (
            <li key={i} className="flex gap-2">
              <ListMarker>{node.type === "orderedList" ? `${start + i}.` : "•"}</ListMarker>
              <div className="min-w-0 flex-1 [&>*+*]:mt-1">
                {item.content.map((child, k) => (
                  <Block key={k} node={child} ctx={ctx} footnotes={footnotes} />
                ))}
              </div>
            </li>
          ))}
        </Tag>
      );
    }
    case "taskList":
      return (
        <ul className="flex flex-col gap-[5px]">
          {node.content.map((item, i) => (
            <li key={i} className="flex gap-2">
              <span className="pt-1">
                <CheckboxMark checked={item.attrs.checked} />
                <span className="sr-only">{item.attrs.checked ? "Done: " : "To do: "}</span>
              </span>
              <div className={clsx("min-w-0 flex-1", item.attrs.checked && "text-fg-3 line-through")}>
                {item.content.map((child, k) => (
                  <Block key={k} node={child} ctx={ctx} footnotes={footnotes} />
                ))}
              </div>
            </li>
          ))}
        </ul>
      );
    case "blockquote":
      return (
        <blockquote className="flex">
          <span className="w-[3px] shrink-0 bg-neutral-strong" aria-hidden />
          <div className="min-w-0 flex-1 py-0.5 pl-3.5 text-fg-2 italic [&>*+*]:mt-2">
            {node.content.map((child, k) => (
              <Block key={k} node={child} ctx={ctx} footnotes={footnotes} />
            ))}
          </div>
        </blockquote>
      );
    case "paperQuote":
      return (
        <blockquote className="flex">
          <span className="w-[3px] shrink-0 bg-neutral-strong" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5 pl-3.5">
            <p className="text-fg-2 italic">
              “<Inline content={node.content} footnotes={footnotes} pageHref={ctx.pageHref} />”
            </p>
            <footer className="flex items-center gap-1.5 not-italic">
              {node.attrs.page && <PageChip page={node.attrs.page} href={ctx.pageHref?.(node.attrs.page)} />}
              <span className="font-sans text-caption text-fg-3">
                {[node.attrs.section, ctx.citation].filter(Boolean).join(" · ")}
              </span>
            </footer>
          </div>
        </blockquote>
      );
    case "codeBlock":
      return (
        <pre className="overflow-x-auto border border-line bg-subtle px-3 py-2">
          <code>{(node.content ?? []).map((t) => t.text).join("")}</code>
        </pre>
      );
    case "horizontalRule":
      return <hr className="border-line" />;
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-line-strong font-sans">
            <tbody>
              {node.content.map((row, r) => (
                <tr
                  key={r}
                  className={clsx(
                    r > 0 && "border-t border-line",
                    r === 0 &&
                      row.content.every((c) => c.type === "tableHeader") &&
                      "border-b border-line-strong bg-subtle",
                  )}
                >
                  {row.content.map((cell, c) => {
                    const Cell = cell.type === "tableHeader" ? "th" : "td";
                    return (
                      <Cell
                        key={c}
                        colSpan={cell.attrs?.colspan}
                        rowSpan={cell.attrs?.rowspan}
                        className={clsx(
                          "border-r border-line px-2.5 py-1.5 text-left align-top last:border-r-0",
                          cell.type === "tableHeader" ? "text-label text-fg-2" : "text-body-sm",
                        )}
                      >
                        {cell.content.map((child, k) => (
                          <Block key={k} node={child} ctx={ctx} footnotes={footnotes} />
                        ))}
                      </Cell>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "figure":
      return <FigureBlock node={node} ctx={ctx} />;
    case "finding":
      // Consecutive findings are grouped into a list by renderBlocks(); this is the fallback.
      return (
        <p id={node.attrs.id} data-block-anchor="" className="scroll-mt-16">
          <FindingItem node={node} ctx={ctx} footnotes={footnotes} />
        </p>
      );
  }
}

function EmptySection({ title, ctx }: { title: string; ctx: RenderContext }) {
  return (
    <div className="flex items-center gap-1.5 border border-dashed border-line-strong bg-subtle px-3 py-2.5 font-sans text-body-sm">
      <span className="text-fg-3">Nothing written yet.</span>
      {ctx.emptySectionHint?.(title)}
    </div>
  );
}

/** A blank line (the editor keeps one at the end of the document). */
const isBlankParagraph = (node: BlockNode) => node.type === "paragraph" && !node.content?.length;

/**
 * Ids of the auto sections (Paper details, Tags) that have something written under them: the
 * only ones NotesRenderer shows (see AutoSectionHead), so an outline of the rendered notes should
 * list them too.
 */
export function writtenAutoSections(nodes: readonly BlockNode[]): Set<string> {
  const written = new Set<string>();
  let auto: string | null = null;
  for (const node of nodes) {
    if (isSectionHeading(node)) auto = node.attrs.auto ? node.attrs.id : null;
    else if (auto !== null && !isBlankParagraph(node)) written.add(auto);
  }
  return written;
}

/**
 * An auto section (Paper details, Tags) that only holds its generated part is left out: the entry
 * header already shows it. Anything written under it is shown, after the generated part, so no
 * text in the notes is ever hidden (exports keep it too).
 */
function AutoSectionHead({
  node,
  ctx,
  footnotes,
}: {
  node: HeadingNode;
  ctx: RenderContext;
  footnotes: FootnoteIndex;
}) {
  const generated = node.attrs.auto ? ctx.autoSection?.(node.attrs.auto) : null;
  return (
    <>
      <h2 id={node.attrs.id}>
        <Inline content={node.content} footnotes={footnotes} pageHref={ctx.pageHref} />
      </h2>
      {generated ?? <p className="font-sans text-caption text-fg-3">Filled in from the entry header.</p>}
    </>
  );
}

/** Render top-level blocks, grouping consecutive findings and marking empty sections. */
function renderBlocks(nodes: BlockNode[], ctx: RenderContext, footnotes: FootnoteIndex) {
  const out: ReactNode[] = [];
  const writtenAuto = writtenAutoSections(nodes);
  let i = 0;
  let skipAuto = false;

  while (i < nodes.length) {
    const node = nodes[i]!;

    if (isSectionHeading(node)) {
      skipAuto = false;
      if (node.attrs.auto) {
        skipAuto = !writtenAuto.has(node.attrs.id);
        if (!skipAuto) out.push(<AutoSectionHead key={node.attrs.id} node={node} ctx={ctx} footnotes={footnotes} />);
      } else {
        out.push(<Block key={node.attrs.id} node={node} ctx={ctx} footnotes={footnotes} />);
        const next = nodes[i + 1];
        const hasBody =
          next !== undefined &&
          !isSectionHeading(next) &&
          !(
            next.type === "paragraph" &&
            !next.content?.length &&
            (nodes[i + 2] === undefined || isSectionHeading(nodes[i + 2]!))
          );
        if (!hasBody)
          out.push(<EmptySection key={`${node.attrs.id}-empty`} title={inlineText(node.content)} ctx={ctx} />);
      }
      i += 1;
      continue;
    }
    if (skipAuto) {
      i += 1;
      continue;
    }

    if (node.type === "finding") {
      const group: FindingNode[] = [];
      while (i < nodes.length && nodes[i]!.type === "finding") group.push(nodes[i++] as FindingNode);
      out.push(
        <ol key={`findings-${group[0]!.attrs.id}`} className="flex flex-col gap-[5px]">
          {group.map((f, k) => (
            <li key={f.attrs.id} id={f.attrs.id} data-block-anchor="" className="flex scroll-mt-16 gap-2">
              <ListMarker>{k + 1}.</ListMarker>
              <div className="min-w-0 flex-1">
                <FindingItem node={f} ctx={ctx} footnotes={footnotes} />
              </div>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    out.push(<Block key={i} node={node} ctx={ctx} footnotes={footnotes} />);
    i += 1;
  }
  return out;
}

export function NotesRenderer({
  doc,
  ctx,
  footnotes,
}: {
  doc: NotesDoc;
  ctx: RenderContext;
  footnotes: { id: string; text: string; page?: number | null }[];
}) {
  const index: FootnoteIndex = new Map(footnotes.map((f, i) => [f.id, i + 1]));
  const captions = docFigureCaptions(doc.content);
  const figureAnchors = new Map<string, string>();
  eachBlock(doc.content, (node) => {
    if (node.type === "figure" && node.attrs.figureId && node.attrs.id && !figureAnchors.has(node.attrs.figureId)) {
      figureAnchors.set(node.attrs.figureId, node.attrs.id);
    }
  });
  const figureIds = [...ctx.figures.keys()];
  const figureNames = new Map(
    figureIds.map((id, i) => [
      id,
      figureName(ctx.figures.get(id)?.label, captions.get(id) ?? ctx.figures.get(id)?.caption, i + 1),
    ]),
  );
  return (
    <div className="notes-doc">
      {renderBlocks(
        doc.content,
        { ...ctx, figureNames, figureAnchors, figureOwners: figureOwners(doc.content) },
        index,
      )}
      {footnotes.length > 0 && (
        <section
          id="footnotes"
          aria-label="Footnotes"
          className="!mt-6 flex flex-col gap-2.5 border-t border-line pt-2.5 font-sans"
        >
          <p className="eyebrow">Footnotes</p>
          <ol className="flex flex-col gap-[3px] text-body-sm text-fg-2">
            {footnotes.map((f, i) => (
              <li key={f.id} id={`fn-${f.id}`} className="scroll-mt-16">
                <strong className="font-semibold">{i + 1}. </strong>
                {f.text}
                {f.page ? (
                  <>
                    {" ("}
                    {ctx.pageHref ? (
                      <Link href={ctx.pageHref(f.page)} className={refLink}>
                        p. {f.page}
                      </Link>
                    ) : (
                      `p. ${f.page}`
                    )}
                    {")."}
                  </>
                ) : null}{" "}
                <NotesAnchor target={`fnref-${f.id}`} aria-label="Back to text" className="text-link no-underline">
                  ↩
                </NotesAnchor>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
