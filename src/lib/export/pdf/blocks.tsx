import { Image as PdfImage, Polyline, Svg, Text, View } from "@react-pdf/renderer";
import { ownedFigureIds } from "@/lib/figures/link";
import type { ReactNode } from "react";
import { blockText, inlineText } from "@/lib/notes/derive";
import { isEmptyParagraph } from "@/lib/notes/normalize";
import type {
  BlockNode,
  CodeBlockNode,
  FigureNode,
  FindingNode,
  HeadingNode,
  OrderedListNode,
  BulletListNode,
  PaperQuoteNode,
  TableNode,
  TaskListNode,
} from "@/lib/notes/schema";
import type { PdfContext } from "./context";
import { hyphenateCode } from "./hyphenate";
import { inlineContent } from "./inline";
import { tableGrid } from "./table-grid";
import { color, small, styles, type Scale, type Style } from "./theme";

type BlockProps<N extends BlockNode = BlockNode> = { node: N; ctx: PdfContext; scale: Scale; depth: number };

const NBSP = "\u00a0";
const BULLETS = ["•", "–", "•"];
const FIGURE_WIDTH = { full: 1, wide: 0.75, half: 0.5 } as const;
/** Tallest a figure image is drawn, so a figure and its caption fit on a page with some text. */
const MAX_IMAGE_HEIGHT = 330;
const MAX_UNBROKEN_TABLE_ROWS = 15;
const MAX_UNBROKEN_TABLE_CHARS = 1500;

const textStyle = (scale: Scale): Style => ({
  fontSize: scale.fontSize,
  lineHeight: scale.lineHeight / scale.fontSize,
});

/** Blocks stacked `gap` points apart. Empty paragraphs take no space, as on the entry page. */
function BlockStack({ nodes, ctx, scale, depth, gap }: Omit<BlockProps, "node"> & { nodes: BlockNode[]; gap: number }) {
  return nodes
    .filter((node) => !isEmptyParagraph(node))
    .map((node, i) => (
      <View key={i} style={i > 0 ? { marginTop: gap } : {}} minPresenceAhead={node.type === "heading" ? 30 : undefined}>
        <Block node={node} ctx={ctx} scale={scale} depth={depth} />
      </View>
    ));
}

export function Block(props: BlockProps): ReactNode {
  const { node, ctx, scale } = props;
  switch (node.type) {
    case "heading":
      return <Heading {...props} node={node} />;
    case "paragraph":
      return node.content?.length ? (
        <Text style={textStyle(scale)}>{inlineContent(node.content, ctx, scale)}</Text>
      ) : null;
    case "bulletList":
    case "orderedList":
      return <List {...props} node={node} />;
    case "taskList":
      return <TaskList {...props} node={node} />;
    case "blockquote":
      return (
        <View style={styles.quote}>
          <View style={styles.quoteBar} />
          <View style={styles.quoteBody}>
            <BlockStack nodes={node.content} ctx={ctx} scale={scale} depth={props.depth} gap={6} />
          </View>
        </View>
      );
    case "paperQuote":
      return <PaperQuote {...props} node={node} />;
    case "codeBlock":
      return <CodeBlock node={node} />;
    case "horizontalRule":
      return <View style={styles.rule} />;
    case "table":
      return <Table {...props} node={node} />;
    case "figure":
      return <Figure node={node} ctx={ctx} />;
    case "finding":
      return <Finding {...props} node={node} />;
    default:
      return null;
  }
}

/** A heading: a link target for `#id` links, and an entry in the PDF's outline if it's a section. */
function Heading({ node, ctx, scale }: BlockProps<HeadingNode>) {
  const title = inlineText(node.content).replace(/\s+/g, " ").trim();
  const section = node.attrs.level === 2;
  // `bookmark` (the PDF outline) is supported by react-pdf but missing from its Text props type.
  const bookmark = section && title ? ({ bookmark: { title, fit: false, expanded: false } } as object) : {};
  return (
    <Text id={node.attrs.id} style={section ? styles.h2 : styles.h3} {...bookmark}>
      {inlineContent(node.content, ctx, scale)}
    </Text>
  );
}

function List({ node, ctx, scale, depth }: BlockProps<BulletListNode | OrderedListNode>) {
  const ordered = node.type === "orderedList";
  const start = ordered ? (node.attrs?.start ?? 1) : 1;
  const widest = String(start + node.content.length - 1).length + 1;
  const markerWidth = ordered
    ? Math.max(scale.fontSize * 1.4, widest * scale.fontSize * 0.62 + 4)
    : scale.fontSize * 1.3;
  return (
    <View>
      {node.content.map((item, i) => (
        <View key={i} style={[{ flexDirection: "row" }, i > 0 ? { marginTop: 3 } : {}]}>
          <Text style={[textStyle(scale), { width: markerWidth, color: color.text2 }]}>
            {ordered ? `${start + i}.` : BULLETS[depth % BULLETS.length]}
          </Text>
          <View style={{ flex: 1 }}>
            <BlockStack nodes={item.content} ctx={ctx} scale={scale} depth={depth + 1} gap={3} />
          </View>
        </View>
      ))}
    </View>
  );
}

function Checkbox({ checked, scale }: { checked: boolean; scale: Scale }) {
  const size = 8.5;
  return (
    <View style={{ width: scale.fontSize * 1.4, paddingTop: (scale.lineHeight - size) / 2 }}>
      <View
        style={[
          styles.checkbox,
          checked
            ? { backgroundColor: color.neutralStrong, borderColor: color.neutralStrong }
            : { backgroundColor: color.white, borderColor: color.lineStrong },
        ]}
      >
        {checked && (
          <Svg width={6} height={6} viewBox="0 0 12 12">
            <Polyline points="2,6.5 5,9.5 10,2.5" stroke={color.white} strokeWidth={2} fill="none" />
          </Svg>
        )}
      </View>
    </View>
  );
}

function TaskList({ node, ctx, scale, depth }: BlockProps<TaskListNode>) {
  return (
    <View>
      {node.content.map((item, i) => (
        <View key={i} style={[{ flexDirection: "row" }, i > 0 ? { marginTop: 3 } : {}]}>
          <Checkbox checked={item.attrs.checked} scale={scale} />
          <View style={[{ flex: 1 }, item.attrs.checked ? { color: color.text3, textDecoration: "line-through" } : {}]}>
            <BlockStack nodes={item.content} ctx={ctx} scale={scale} depth={depth + 1} gap={3} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** "p. 4" as a bordered chip on its own (not inside a line of text). */
function PageChip({ page, style }: { page: number; style?: Style }) {
  return <Text style={style ? [styles.chip, style] : styles.chip}>{`p.${NBSP}${page}`}</Text>;
}

function PaperQuote({ node, ctx, scale }: BlockProps<PaperQuoteNode>) {
  const source = [node.attrs.section, ctx.citation].filter(Boolean).join(" · ");
  return (
    <View style={styles.quote}>
      <View style={styles.quoteBar} />
      <View style={styles.quoteBody}>
        <Text style={textStyle(scale)}>“{inlineContent(node.content, ctx, scale)}”</Text>
        {(node.attrs.page || source) && (
          <View style={styles.quoteFooter}>
            {node.attrs.page ? <PageChip page={node.attrs.page} style={{ marginRight: 5 }} /> : null}
            {source && <Text style={styles.caption}>{source}</Text>}
          </View>
        )}
      </View>
    </View>
  );
}

/** Code with its indentation kept: leading spaces become non-breaking so lines can't lose them. */
function codeLines(node: CodeBlockNode): string {
  return (node.content ?? [])
    .map((t) => t.text)
    .join("")
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => {
      const expanded = line.replace(/\t/g, "    ");
      const indent = /^ */.exec(expanded)![0].length;
      return NBSP.repeat(indent) + expanded.slice(indent) || NBSP;
    })
    .join("\n");
}

function CodeBlock({ node }: { node: CodeBlockNode }) {
  return (
    <View style={styles.codeBlock}>
      <Text style={styles.codeText} hyphenationCallback={hyphenateCode}>
        {codeLines(node)}
      </Text>
    </View>
  );
}

/** Blocks drawn in one piece (never split across pages). */
export function keepsTogether(node: BlockNode): boolean {
  return node.type === "figure" || (node.type === "table" && fitsOnAPage(node));
}

/** Whether a table is surely shorter than a page, so it can be kept in one piece. */
function fitsOnAPage(node: TableNode): boolean {
  const chars = node.content.reduce(
    (sum, row) => sum + row.content.reduce((n, cell) => n + cell.content.map(blockText).join(" ").length, 0),
    0,
  );
  return node.content.length <= MAX_UNBROKEN_TABLE_ROWS && chars <= MAX_UNBROKEN_TABLE_CHARS;
}

function Table({ node, ctx }: BlockProps<TableNode>) {
  const grid = tableGrid(node.content);
  const headerRow = node.content[0]?.content.every((cell) => cell.type === "tableHeader") ?? false;
  // A small table moves to the next page whole; a long one breaks between rows, never right
  // after its header row.
  return (
    <View style={styles.table} wrap={!fitsOnAPage(node)}>
      {grid.rows.map((slots, r) => (
        <View
          key={r}
          wrap={false}
          minPresenceAhead={r === 0 && headerRow ? 40 : undefined}
          style={[styles.tableRow, r === 0 && headerRow ? { backgroundColor: color.subtle } : {}]}
        >
          {slots.map((slot, c) => {
            const frame: Style = {
              // Percentages (border-box) rather than flex-grow, so padding can't shift columns.
              width: `${(slot.span / grid.columns) * 100}%`,
              borderLeftWidth: c > 0 ? 0.75 : 0,
              borderLeftColor: color.line,
              // Rows are separated by each slot's top border; a covered slot has none, so it
              // reads as part of the cell above.
              borderTopWidth: r > 0 && slot.kind !== "covered" ? 0.75 : 0,
              borderTopColor: r === 1 && headerRow ? color.lineStrong : color.line,
            };
            if (slot.kind !== "cell") {
              const shaded = slot.kind === "covered" && slot.header;
              return <View key={c} style={shaded ? [frame, { backgroundColor: color.subtle }] : frame} />;
            }
            const header = slot.cell.type === "tableHeader";
            return (
              <View
                key={c}
                style={[
                  frame,
                  styles.tableCell,
                  header ? { backgroundColor: color.subtle, fontWeight: 600, color: color.text2 } : {},
                ]}
              >
                <BlockStack nodes={slot.cell.content} ctx={ctx} scale={small} depth={0} gap={3} />
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Image size (pt) inside the figure frame: at most 1pt per pixel, the frame's width and MAX_IMAGE_HEIGHT. */
export function imageBox(image: { width: number; height: number }, frameWidth: number) {
  const ratio = image.height / image.width;
  let width = Math.min(frameWidth, image.width);
  let height = width * ratio;
  if (height > MAX_IMAGE_HEIGHT) {
    height = MAX_IMAGE_HEIGHT;
    width = height / ratio;
  }
  return { width, height };
}

function Figure({ node, ctx }: { node: FigureNode; ctx: PdfContext }) {
  const figure = node.attrs.figureId ? ctx.figures.get(node.attrs.figureId) : undefined;
  const label = figure?.label ?? null;
  const caption = node.attrs.caption || figure?.caption || "";
  const frameWidth = ctx.contentWidth * FIGURE_WIDTH[node.attrs.width];
  const image = figure?.image;
  const size = image ? imageBox(image, frameWidth - 1.5) : null;
  return (
    <View wrap={false} style={{ width: frameWidth, maxWidth: "100%" }}>
      <View style={styles.figureImageBox}>
        {image && size ? (
          <PdfImage src={{ data: image.data, format: image.format }} style={{ ...size, objectFit: "contain" }} />
        ) : (
          <View style={[styles.figurePlaceholder, { width: "100%", alignItems: "center", justifyContent: "center" }]}>
            <Text>{node.attrs.figureId ? "Image not available" : "No image chosen"}</Text>
          </View>
        )}
      </View>
      {(label || caption || node.attrs.page) && (
        <View style={styles.figureCaption}>
          <Text style={{ flex: 1, color: color.text2 }}>
            {label && <Text style={{ fontWeight: 600, color: color.text }}>{label}</Text>}
            {label && caption ? " — " : ""}
            {caption}
          </Text>
          {node.attrs.page ? <PageChip page={node.attrs.page} style={{ marginLeft: 6 }} /> : null}
        </View>
      )}
    </View>
  );
}

function Finding({ node, ctx, scale }: BlockProps<FindingNode>) {
  const title = node.attrs.title.trim();
  const figures = ownedFigureIds(node, ctx.figureOwners)
    .map((id) => ctx.figures.get(id)?.label)
    .filter((label): label is string => Boolean(label));
  return (
    <View style={styles.finding}>
      <Text style={[styles.findingLabel, { marginTop: Math.max(0, (scale.lineHeight - 12.5) / 2) }]}>
        {node.attrs.label || "F"}
      </Text>
      <View style={{ flex: 1 }}>
        <Text style={textStyle(scale)}>
          {title && <Text style={{ fontWeight: 600 }}>{/[.!?:]$/.test(title) ? title : `${title}.`}</Text>}
          {title && node.content?.length ? " " : ""}
          {inlineContent(node.content, ctx, scale)}
        </Text>
        {figures.length > 0 && <Text style={[styles.caption, { marginTop: 2 }]}>Figures: {figures.join(", ")}</Text>}
      </View>
    </View>
  );
}
