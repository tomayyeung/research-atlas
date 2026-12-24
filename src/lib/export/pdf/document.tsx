import { Document, Page, Text, View } from "@react-pdf/renderer";
import { figureOwners } from "@/lib/figures/link";
import type { ReactNode } from "react";
import { statusMeta } from "@/lib/domain";
import { authorFullName, formatCitation, shortCitation, sourceHost, yearOf } from "@/lib/format";
import { deriveNotes } from "@/lib/notes/derive";
import { eachBlock } from "@/lib/notes/markdown/identity";
import { isEmptyParagraph } from "@/lib/notes/normalize";
import { isSectionHeading, type BlockNode, type FootnoteNode, type NotesDoc } from "@/lib/notes/schema";
import { exportDoc } from "../prepare";
import { formatDayInZone } from "../timezone";
import type { ExportInput, ExportPaper, PageSize } from "../types";
import { Block, keepsTogether } from "./blocks";
import { footnoteAnchor, type PdfContext } from "./context";
import { body, contentWidth, footerTop, styles } from "./theme";

/** Authors listed in the title block before "+N more". */
const AUTHORS_SHOWN = 12;

function TitleBlock({
  paper,
  exportedAt,
  timeZone,
}: {
  paper: ExportPaper;
  exportedAt: Date;
  timeZone: string | undefined;
}) {
  const names = paper.authors.map(authorFullName).filter(Boolean);
  const hidden = names.length - AUTHORS_SHOWN;
  const citation = formatCitation(paper);
  const host = sourceHost(paper.sourceUrl);
  // The citation carries the DOI and PMID; these are the other identifiers the paper may have.
  const ids = [paper.arxivId ? `arXiv:${paper.arxivId}` : null, !paper.doi && host ? `Source: ${host}` : null];
  const meta = [
    `Status: ${statusMeta(paper.status).label}`,
    ...ids,
    paper.tags.length ? `Tags: ${paper.tags.map((t) => t.name).join(", ")}` : null,
    // The viewer's calendar day (the export link passes their time zone), not the server's.
    `Exported ${formatDayInZone(exportedAt, timeZone)} from Research Atlas`,
  ].filter(Boolean);
  return (
    <View>
      <Text style={styles.eyebrow}>Notes</Text>
      <Text style={styles.title}>{paper.title || "Untitled paper"}</Text>
      {names.length > 0 && (
        <Text style={styles.authors}>
          {names.slice(0, AUTHORS_SHOWN).join(", ")}
          {hidden > 0 ? ` +${hidden} more` : ""}
        </Text>
      )}
      <Text style={styles.citation}>{citation}</Text>
      <Text style={styles.meta}>{meta.join("  ·  ")}</Text>
      <View style={styles.titleRule} />
    </View>
  );
}

/** Whether a section heading at `index` has nothing under it before the next section. */
function sectionIsEmpty(nodes: BlockNode[], index: number): boolean {
  for (let i = index + 1; i < nodes.length && !isSectionHeading(nodes[i]!); i += 1)
    if (!isEmptyParagraph(nodes[i]!)) return false;
  return true;
}

/** Space above a top-level block. */
function gapAbove(node: BlockNode, first: boolean): number {
  if (first) return 6;
  if (node.type !== "heading") return 8;
  return isSectionHeading(node) ? 18 : 12;
}

/**
 * Top-level blocks with section spacing, and "Nothing written yet." under empty sections.
 * Headings never end a page: a heading, any subheadings right under it (H2 + H3) and, when it
 * can't break across pages (a figure, a small table), the block after them are laid out as one
 * unbreakable piece; before a block that can break, the piece asks for room for its first lines.
 */
function Body({ nodes, ctx }: { nodes: BlockNode[]; ctx: PdfContext }) {
  const visible = nodes.map((node, index) => ({ node, index })).filter(({ node }) => !isEmptyParagraph(node));
  if (visible.length === 0) return <Text style={[styles.emptySection, { marginTop: 8 }]}>No notes yet.</Text>;

  const out: ReactNode[] = [];
  let k = 0;
  while (k < visible.length) {
    const { node, index } = visible[k]!;
    if (node.type !== "heading") {
      out.push(
        <View key={index} style={{ marginTop: gapAbove(node, k === 0) }}>
          <Block node={node} ctx={ctx} scale={body} depth={0} />
        </View>,
      );
      k += 1;
      continue;
    }

    // The heading chain: this heading and the subheadings directly under it.
    const chain = [visible[k]!];
    while (k + chain.length < visible.length) {
      const next = visible[k + chain.length]!.node;
      if (next.type !== "heading" || isSectionHeading(next)) break;
      chain.push(visible[k + chain.length]!);
    }
    const after = visible[k + chain.length]?.node;
    const keepBlock = after !== undefined && after.type !== "heading" && keepsTogether(after);
    out.push(
      <View
        key={index}
        style={{ marginTop: gapAbove(node, k === 0) }}
        wrap={false}
        minPresenceAhead={keepBlock || after === undefined || after.type === "heading" ? undefined : 48}
      >
        {chain.map((item, c) => (
          <View key={item.index} style={c === 0 ? undefined : { marginTop: gapAbove(item.node, false) }}>
            <Block node={item.node} ctx={ctx} scale={body} depth={0} />
            {isSectionHeading(item.node) && sectionIsEmpty(nodes, item.index) && (
              <Text style={[styles.emptySection, { marginTop: 3 }]}>Nothing written yet.</Text>
            )}
          </View>
        ))}
        {keepBlock && (
          <View style={{ marginTop: 8 }}>
            <Block node={after} ctx={ctx} scale={body} depth={0} />
          </View>
        )}
      </View>,
    );
    k += chain.length + (keepBlock ? 1 : 0);
  }
  return out;
}

/** Width of the footnote number column: fits the widest number ("100.") at 8.5pt. */
export function footnoteNumberWidth(count: number): number {
  return Math.max(16, (String(Math.max(count, 1)).length + 1) * 8.5 * 0.62 + 4);
}

function FootnoteRow({ f, n, width }: { f: FootnoteNode["attrs"]; n: number; width: number }) {
  return (
    <View id={footnoteAnchor(n)} style={styles.footnote} wrap={false}>
      <Text style={{ width, flexShrink: 0, fontWeight: 600 }}>{n}.</Text>
      <Text style={{ flex: 1 }}>
        {f.text}
        {f.page ? ` (p. ${f.page})` : ""}
      </Text>
    </View>
  );
}

/** The footnote list; the "Footnotes" heading stays on the page of the first footnote. */
function Footnotes({ footnotes }: { footnotes: FootnoteNode["attrs"][] }) {
  const width = footnoteNumberWidth(footnotes.length);
  const [first, ...rest] = footnotes;
  if (!first) return null;
  return (
    <>
      <View style={styles.footnotes} wrap={false}>
        <Text style={styles.eyebrow}>Footnotes</Text>
        <FootnoteRow f={first} n={1} width={width} />
      </View>
      {rest.map((f, i) => (
        <FootnoteRow key={i} f={f} n={i + 2} width={width} />
      ))}
    </>
  );
}

function Footer({ citation, size }: { citation: string; size: PageSize }) {
  return (
    <View style={[styles.footer, { top: footerTop(size) }]} fixed>
      <Text>{citation} · Notes</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

function headingIds(doc: NotesDoc): Set<string> {
  const ids = new Set<string>();
  eachBlock(doc.content, (node) => {
    if (node.type === "heading") ids.add(node.attrs.id);
  });
  return ids;
}

/** The notes as a PDF document (react-pdf element tree). */
export function NotesPdf({ input }: { input: ExportInput }) {
  const { paper, exportedAt, options } = input;
  const doc = exportDoc(input.doc);
  const { footnotes } = deriveNotes(doc);
  const citation = shortCitation(paper.authors, yearOf(paper.publishedOn));
  const ctx: PdfContext = {
    figures: input.figures,
    figureOwners: figureOwners(doc.content),
    footnotes: new Map(footnotes.map((f, i) => [f.id, i + 1])),
    anchors: headingIds(doc),
    citation,
    contentWidth: contentWidth(options.pageSize),
  };

  return (
    <Document
      title={`${paper.title} — notes`}
      subject={formatCitation(paper)}
      keywords={paper.tags.map((t) => t.name).join(", ")}
      creator="Research Atlas"
      producer="Research Atlas"
      language="en"
      creationDate={exportedAt}
    >
      <Page size={options.pageSize} style={styles.page}>
        <TitleBlock paper={paper} exportedAt={exportedAt} timeZone={options.timeZone} />
        <Body nodes={doc.content} ctx={ctx} />
        {footnotes.length > 0 && <Footnotes footnotes={footnotes} />}
        <Footer citation={citation} size={options.pageSize} />
      </Page>
    </Document>
  );
}
