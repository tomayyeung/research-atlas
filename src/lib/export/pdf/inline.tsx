import { Link, Text } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import type { InlineNode, Mark, TextNode } from "@/lib/notes/schema";
import { footnoteAnchor, type PdfContext } from "./context";
import { color, MONO_STACK, type Scale, type Style } from "./theme";

const NBSP = "\u00a0";

/** Where a link may point in the PDF: the web, mail, or a heading of this document. */
export function linkTarget(href: string, anchors: Set<string>): string | null {
  if (href.startsWith("#")) return anchors.has(href.slice(1)) ? href : null;
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function markStyle(marks: Mark[], scale: Scale, linked: boolean): Style {
  const style: Style = {};
  let underline = linked;
  let strike = false;
  for (const mark of marks) {
    switch (mark.type) {
      case "bold":
        style.fontWeight = 600;
        break;
      case "italic":
        style.fontStyle = "italic";
        break;
      case "underline":
        underline = true;
        break;
      case "strike":
        strike = true;
        break;
      case "code":
        style.fontFamily = MONO_STACK;
        style.fontSize = scale.fontSize * 0.9;
        style.backgroundColor ??= color.subtle;
        break;
      case "highlight":
        style.backgroundColor = color.highlight;
        break;
      case "link":
      case "comment":
        // Links wrap the run (see TextRun); comments are private and never exported.
        break;
    }
  }
  if (underline && strike) style.textDecoration = "underline line-through";
  else if (underline) style.textDecoration = "underline";
  else if (strike) style.textDecoration = "line-through";
  if (linked) style.color = color.link;
  return style;
}

function TextRun({ node, ctx, scale }: { node: TextNode; ctx: PdfContext; scale: Scale }) {
  const marks = node.marks ?? [];
  const href = marks.find((m) => m.type === "link")?.attrs.href;
  const target = href ? linkTarget(href, ctx.anchors) : null;
  const run = <Text style={markStyle(marks, scale, Boolean(target))}>{node.text}</Text>;
  return target ? <Link src={target}>{run}</Link> : run;
}

/** Inline content as children of a <Text>: marks, links, page chips, footnote references. */
export function inlineContent(content: InlineNode[] | undefined, ctx: PdfContext, scale: Scale): ReactNode[] {
  return (content ?? []).map((node, i) => {
    switch (node.type) {
      case "text":
        return <TextRun key={i} node={node} ctx={ctx} scale={scale} />;
      case "hardBreak":
        return <Text key={i}>{"\n"}</Text>;
      case "pageChip":
        return <PageChipText key={i} page={node.attrs.page} scale={scale} />;
      case "footnote": {
        const n = ctx.footnotes.get(node.attrs.id);
        if (!n) return null;
        return (
          <Link key={i} src={`#${footnoteAnchor(n)}`} style={{ textDecoration: "none" }}>
            <Text style={{ fontSize: scale.fontSize * 0.68, verticalAlign: "super", color: color.link }}>{n}</Text>
          </Link>
        );
      }
    }
  });
}

/** "p. 4" as an inline run (a PDF can't put a bordered box inside a line of text). */
export function PageChipText({ page, scale }: { page: number; scale: Scale }) {
  return (
    <Text
      style={{
        fontFamily: MONO_STACK,
        fontSize: scale.fontSize * 0.8,
        fontStyle: "normal",
        fontWeight: 400,
        color: color.link,
        backgroundColor: color.subtle,
      }}
    >
      {`${NBSP}p.${NBSP}${page}${NBSP}`}
    </Text>
  );
}
