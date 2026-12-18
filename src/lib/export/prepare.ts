import { authorFullName, doiUrl, formatJournalVolume, formatPages, formatPublished, sourceHost } from "@/lib/format";
import { link, p, text, ul } from "@/lib/notes/builders";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { AutoSection, BlockNode, InlineNode, NotesDoc } from "@/lib/notes/schema";
import type { ExportPaper } from "./types";

/**
 * The document as exported, in canonical form (normalizeDoc), with comment marks removed
 * (comments are the owner's private notes and are never exported) and the auto sections (Paper
 * details, Tags) filled in from the paper's structured fields, as the entry page shows them in its
 * header. Anything written under an auto section is kept after the generated part.
 */
export function exportDoc(doc: NotesDoc, paper: ExportPaper): NotesDoc {
  const content: BlockNode[] = [];
  for (const node of stripComments(normalizeDoc(doc).content)) {
    content.push(node);
    if (node.type === "heading" && node.attrs.auto) content.push(...autoSectionBlocks(node.attrs.auto, paper));
  }
  return { type: "doc", content };
}

export function autoSectionBlocks(section: AutoSection, paper: ExportPaper): BlockNode[] {
  return section === "paper_details" ? paperDetailBlocks(paper) : tagBlocks(paper);
}

function row(label: string, ...value: InlineNode[]): InlineNode[] {
  return [text(`${label}:`, "bold"), text(" "), ...value];
}

function paperDetailBlocks(paper: ExportPaper): BlockNode[] {
  const rows: InlineNode[][] = [];
  const authors = paper.authors.map(authorFullName).filter(Boolean);
  if (authors.length) rows.push(row(authors.length > 1 ? "Authors" : "Author", text(authors.join(", "))));
  if (paper.journal || paper.volume || paper.issue)
    rows.push(row("Journal", text(formatJournalVolume(paper.journal, paper.volume, paper.issue))));
  if (paper.publishedOn)
    rows.push(row("Published", text(formatPublished(paper.publishedOn, paper.publishedPrecision))));
  if (paper.pages) rows.push(row("Pages", text(formatPages(paper.pages))));
  if (paper.doi) rows.push(row("DOI", link(paper.doi, doiUrl(paper.doi))));
  if (paper.pmid)
    rows.push(row("PMID", link(paper.pmid, `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(paper.pmid)}/`)));
  if (paper.arxivId) rows.push(row("arXiv", link(paper.arxivId, `https://arxiv.org/abs/${encodeURI(paper.arxivId)}`)));
  const host = sourceHost(paper.sourceUrl);
  if (paper.sourceUrl && host) rows.push(row("Source", link(host, paper.sourceUrl)));
  return rows.length ? [ul(...rows)] : [p(text("No paper details yet.", "italic"))];
}

function tagBlocks(paper: ExportPaper): BlockNode[] {
  const byType = new Map<string, string[]>();
  for (const tag of paper.tags) byType.set(tag.type, [...(byType.get(tag.type) ?? []), tag.name]);
  if (byType.size === 0) return [p(text("No tags yet.", "italic"))];
  return [ul(...[...byType].map(([type, names]) => row(type, text(names.join(", ")))))];
}

function stripInline(content: InlineNode[]): InlineNode[] {
  return content.map((node) => {
    if (node.type !== "text" || !node.marks?.some((m) => m.type === "comment")) return node;
    const marks = node.marks.filter((m) => m.type !== "comment");
    return marks.length ? { type: "text", text: node.text, marks } : { type: "text", text: node.text };
  });
}

function stripComments(blocks: BlockNode[]): BlockNode[] {
  return blocks.map((node): BlockNode => {
    switch (node.type) {
      case "heading":
      case "paragraph":
      case "paperQuote":
      case "finding":
        return node.content ? ({ ...node, content: stripInline(node.content) } as BlockNode) : node;
      case "bulletList":
      case "orderedList":
        return { ...node, content: node.content.map((item) => ({ ...item, content: stripComments(item.content) })) };
      case "taskList":
        return { ...node, content: node.content.map((item) => ({ ...item, content: stripComments(item.content) })) };
      case "blockquote":
        return { ...node, content: stripComments(node.content) };
      case "table":
        return {
          ...node,
          content: node.content.map((r) => ({
            ...r,
            content: r.content.map((cell) => ({ ...cell, content: stripComments(cell.content) })),
          })),
        };
      case "codeBlock":
      case "horizontalRule":
      case "figure":
        return node;
    }
  });
}
