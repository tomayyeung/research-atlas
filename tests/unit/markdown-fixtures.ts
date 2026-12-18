/**
 * Fixtures for the Markdown dialect tests: a seeded random document generator that covers every
 * node and mark of the schema, and documents shaped like the seed data (scripts/seed.ts runs its
 * seeding on import, so its notes can't be imported here; these mirror them with the same builders).
 */
import {
  b,
  blockquote,
  code,
  doc,
  figure,
  finding,
  footnote,
  h2,
  h3,
  hr,
  i,
  link,
  newId,
  ol,
  p,
  pageChip,
  paperQuote,
  table,
  tasks,
  templateDoc,
  text,
  ul,
} from "@/lib/notes/builders";
import type {
  BlockNode,
  FigureWidth,
  InlineNode,
  ListItemNode,
  Mark,
  NotesDoc,
  TableCellNode,
  TableRowNode,
} from "@/lib/notes/schema";

// ---------------------------------------------------------------------------------------------
// Seeded PRNG

export type Random = {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  chance(p: number): boolean;
};

export function random(seed: number): Random {
  let state = seed >>> 0;
  const next = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => items[Math.floor(next() * items.length)]!,
    chance: (p) => next() < p,
  };
}

// ---------------------------------------------------------------------------------------------
// Random documents

/** Text fragments chosen to collide with every piece of Markdown syntax. */
// prettier-ignore
const FRAGMENTS = [
  "a", "b", "word", "PINK1", "x", "Zebra", "über", "中文", "日本語", "😀", "👩‍🔬", "é", "ß", "12", "0", "3.14", " ", " ",
  "  ", "\t", "\u00a0", "\u3000", "\n", "\r\n", "*", "**", "_", "__", "`", "``", "```", "~", "~~", "~~~", "=", "==",
  "+", "++", "Ca2+", "#", "##", "# ", ">", "> ", "<", "<a>", "<http://x.y>", "|", "||", "[", "]", "[x]", "[ ]", "[^1]",
  "(", ")", "{", "}", "{#id}", "!", "![", "&", "&amp;", "&#32;", "&copy;", "&x", ";", ":", "::", ":::", ":page[4]",
  ":br", ":comment[x]", "::empty", "10:30", "a:b", "-", "- ", "--", "---", "1.", "1. ", "2)", "99999.", "\\", "\\\\",
  "\\*", "'", '"', "^", "$", "%", "@", "a@b.co", "http://example.com", "www.x.org", "/", ".", ",", "?", "\u200b",
  "\u{1f389}", "^1", "^2",
];

function randomString(r: Random, maxParts = 6): string {
  let out = "";
  const parts = r.int(1, maxParts);
  for (let k = 0; k < parts; k++) out += r.pick(FRAGMENTS);
  return out;
}

const HREFS = [
  "https://example.com",
  "https://example.com/a_b*c?q=1&r=2#frag",
  "mailto:someone@example.com",
  "/relative/path",
  "#anchor",
  "https://x.y/[brackets]|pipe\\back<angle>",
  "https://example.com/&amp;",
];
const COMMENT_IDS = ["c1", "c2", "cmt_8f2a", "A-b_9"];
const LANGUAGES = [null, "python", "js", "c++", "weird`lang", "a\\b", "&amp;", "two words"];

function randomMarks(r: Random): Mark[] {
  const marks: Mark[] = [];
  if (r.chance(0.3)) marks.push({ type: "bold" });
  if (r.chance(0.3)) marks.push({ type: "italic" });
  if (r.chance(0.15)) marks.push({ type: "underline" });
  if (r.chance(0.15)) marks.push({ type: "strike" });
  if (r.chance(0.15)) marks.push({ type: "highlight" });
  if (r.chance(0.15)) marks.push({ type: "code" });
  if (r.chance(0.15)) marks.push({ type: "link", attrs: { href: r.pick(HREFS) } });
  if (r.chance(0.12)) marks.push({ type: "comment", attrs: { id: r.pick(COMMENT_IDS) } });
  if (r.chance(0.04)) marks.push({ type: "comment", attrs: { id: r.pick(COMMENT_IDS) } });
  return marks;
}

function randomPage(r: Random): number {
  return r.pick([1, 2, 7, 12, 99, 314, 1000]);
}

export function randomInline(r: Random, options: { footnotes?: boolean } = {}): InlineNode[] {
  const out: InlineNode[] = [];
  const count = r.int(0, 7);
  // Neighbouring text nodes often share some marks, as in real documents.
  let marks = randomMarks(r);
  for (let k = 0; k < count; k++) {
    const roll = r.next();
    if (roll < 0.72) {
      if (r.chance(0.5)) marks = randomMarks(r);
      const node: InlineNode = { type: "text", text: randomString(r) };
      if (marks.length) node.marks = marks;
      out.push(node);
    } else if (roll < 0.82) {
      out.push({ type: "hardBreak" });
    } else if (roll < 0.91) {
      out.push(pageChip(randomPage(r)));
    } else if (options.footnotes !== false) {
      out.push({
        type: "footnote",
        attrs: {
          id: newId("fn"),
          text: r.chance(0.1) ? "" : randomString(r, 8),
          page: r.chance(0.4) ? randomPage(r) : null,
        },
      });
    }
  }
  return out;
}

function randomItem(r: Random, depth: number): BlockNode[] {
  const blocks: BlockNode[] = [{ type: "paragraph", content: randomInline(r) }];
  if (depth > 0 && r.chance(0.3)) blocks.push(...randomBlocks(r, depth - 1, 2));
  return blocks;
}

function randomCell(r: Random, depth: number, header: boolean): TableCellNode {
  const complex = depth > 0 && r.chance(0.15);
  return {
    type: header ? "tableHeader" : "tableCell",
    attrs: { colspan: r.chance(0.08) ? 2 : 1, rowspan: r.chance(0.05) ? 2 : 1 },
    content: complex ? randomBlocks(r, depth - 1, 3) : [{ type: "paragraph", content: randomInline(r) }],
  };
}

function randomTable(r: Random, depth: number): BlockNode {
  const columns = r.int(1, 4);
  const rows: TableRowNode[] = [];
  const headerRow = r.chance(0.8);
  for (let row = 0, count = r.int(1, 4); row < count; row++) {
    const cells: TableCellNode[] = [];
    for (let c = 0; c < columns; c++) {
      const header = row === 0 ? headerRow : r.chance(0.05);
      cells.push(randomCell(r, depth, header));
    }
    rows.push({ type: "tableRow", content: cells });
  }
  return { type: "table", content: rows };
}

export function randomBlock(r: Random, depth: number): BlockNode {
  const kinds = [
    "heading",
    "paragraph",
    "paragraph",
    "paragraph",
    "empty",
    "bulletList",
    "orderedList",
    "taskList",
    "blockquote",
    "paperQuote",
    "codeBlock",
    "horizontalRule",
    "table",
    "figure",
    "finding",
  ] as const;
  switch (r.pick(kinds)) {
    case "heading":
      return {
        type: "heading",
        attrs: { level: r.chance(0.6) ? 2 : 3, id: newId("sec"), auto: r.pick([null, null, "paper_details", "tags"]) },
        content: randomInline(r),
      };
    case "paragraph":
      return { type: "paragraph", content: randomInline(r) };
    case "empty":
      return { type: "paragraph" };
    case "bulletList":
      return { type: "bulletList", content: listItems(r, depth) };
    case "orderedList":
      return { type: "orderedList", attrs: { start: r.pick([1, 1, 0, 3, 10, 999]) }, content: listItems(r, depth) };
    case "taskList":
      return {
        type: "taskList",
        content: Array.from({ length: r.int(1, 3) }, () => ({
          type: "taskItem" as const,
          attrs: { checked: r.chance(0.5) },
          content: randomItem(r, depth),
        })),
      };
    case "blockquote":
      return { type: "blockquote", content: depth > 0 ? randomBlocks(r, depth - 1, 3) : [p(randomString(r))] };
    case "paperQuote":
      return {
        type: "paperQuote",
        attrs: {
          highlightId: r.chance(0.5) ? newId("hl") : null,
          page: r.chance(0.7) ? randomPage(r) : null,
          section: r.pick([null, "Results", "", "Results & Discussion", 'He said "hi"', "a]b|c"]),
        },
        content: randomInline(r),
      };
    case "codeBlock": {
      const lines = Array.from({ length: r.int(0, 4) }, () => randomString(r));
      return {
        type: "codeBlock",
        attrs: { language: r.pick(LANGUAGES) },
        content: [{ type: "text", text: lines.join("\n") }],
      };
    }
    case "horizontalRule":
      return hr();
    case "table":
      return randomTable(r, depth);
    case "figure":
      return {
        type: "figure",
        attrs: {
          id: newId("fig"),
          figureId: r.chance(0.7) ? crypto.randomUUID() : null,
          caption: r.chance(0.2) ? "" : randomString(r, 8),
          page: r.chance(0.6) ? randomPage(r) : null,
          width: r.pick<FigureWidth>(["full", "wide", "half"]),
        },
      };
    case "finding":
      return {
        type: "finding",
        attrs: {
          id: newId("fnd"),
          label: r.pick(["F1", "F2", "F10", "", "weird label"]),
          title: r.chance(0.2) ? "" : randomString(r, 5),
          figureIds: Array.from({ length: r.int(0, 2) }, () => crypto.randomUUID()),
        },
        content: randomInline(r),
      };
  }
}

function listItems(r: Random, depth: number): ListItemNode[] {
  return Array.from({ length: r.int(1, 3) }, () => ({ type: "listItem" as const, content: randomItem(r, depth) }));
}

export function randomBlocks(r: Random, depth: number, max: number): BlockNode[] {
  return Array.from({ length: r.int(1, max) }, () => randomBlock(r, depth));
}

export function randomDoc(seed: number): NotesDoc {
  const r = random(seed);
  return { type: "doc", content: randomBlocks(r, 2, 8) };
}

// ---------------------------------------------------------------------------------------------
// Documents shaped like the seed data

const SEED_TEMPLATE = [
  "Paper details",
  "Research question",
  "Hypothesis & objectives",
  "Methods",
  "Key findings",
  "Figures & images",
  "Interpretation",
  "Limitations",
  "Personal notes",
  "Related research",
  "Tags",
];

export function seedLikeDocs(): { name: string; doc: NotesDoc }[] {
  const fig = { f2b: crypto.randomUUID(), f3a: crypto.randomUUID(), f4c: crypto.randomUUID(), f5: crypto.randomUUID() };
  return [
    { name: "template", doc: templateDoc(SEED_TEMPLATE) },
    {
      name: "full notes (Lee 2023)",
      doc: doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p(
          "Which genes, beyond the known ",
          code("PINK1"),
          "/",
          code("PRKN"),
          " machinery, decide whether ",
          code("PINK1"),
          " is ",
          b("stabilized"),
          " on the outer mitochondrial membrane after depolarization? The authors frame this as a gap in how cells ",
          i("sense"),
          " damaged mitochondria",
          footnote("Background reading is listed under Related research once linked."),
          ".",
        ),
        paperQuote(
          "Although PINK1 accumulation is the first committed step of mitophagy, the factors that license its stabilization remain largely unknown.",
          2,
          "Introduction",
        ),
        h2("Hypothesis & objectives"),
        p(
          "They expected an unbiased loss-of-function screen to reveal regulators acting ",
          b("upstream"),
          " of Parkin recruitment, and set out to:",
        ),
        ol(
          ["Screen ~19,000 genes for effects on PINK1-GFP stabilization"],
          ["Validate the top hits by imaging and biochemistry"],
          ["Test whether the hits act through mitochondrial import"],
        ),
        h2("Methods"),
        h3("Experimental groups"),
        table(
          ["Group", "Cell line", "Treatment", "Readout"],
          [
            ["Control", "HeLa YFP-Parkin", "DMSO, 3 h", "PINK1-GFP (FACS)"],
            ["Depolarized", "HeLa YFP-Parkin", "CCCP 10 µM, 3 h", "PINK1-GFP (FACS)"],
            ["Rescue", "KO + WT / dead", "CCCP 10 µM, 3 h", "mt-Keima flux"],
          ],
        ),
        ul(
          ["Genome-wide CRISPR KO library (Brunello, 4 guides per gene)"],
          ["FACS sorting into PINK1-GFP high and low bins"],
          ["Confocal imaging of ", code("TOMM20"), ", PINK1 and Parkin"],
        ),
        h2("Key findings"),
        finding(
          "F1",
          "12 new regulators",
          ["Knockout of 12 candidate genes cut Parkin recruitment by >50% after CCCP"],
          [fig.f3a],
        ),
        finding(
          "F2",
          "Stabilization without damage",
          ["PINK1 accumulates without depolarization when the top hit is lost"],
          [fig.f2b],
        ),
        finding(
          "F3",
          "Catalytic activity matters",
          ["Wild-type but not catalytic-dead rescue restores normal turnover"],
          [fig.f4c],
        ),
        finding("F4", "Holds in neurons", ["Effect holds in iPSC-derived neurons"], [fig.f5]),
        h2("Figures & images"),
        figure(
          fig.f3a,
          "Parkin recruitment after CCCP for the top 12 hits. My read: genes 1–4 carry most of the effect.",
          7,
        ),
        h2("Interpretation"),
        p(
          "The screen points to a licensing step that sits between import arrest and PINK1 autophosphorylation. If the top hit normally ",
          "keeps PINK1 moving through the TOM complex, losing it would explain stabilization without depolarization (F2).",
        ),
        h2("Limitations"),
        h2("Personal notes"),
        tasks(
          [true, "Compare with Patel 2022 (lysosomal arginine sensing): both are about organelle quality control"],
          [
            false,
            "Check how much endogenous Parkin HeLa cells have",
            footnote("HeLa cells express almost no Parkin, so the authors overexpress YFP-Parkin", 3),
          ],
          [false, "Re-read supplementary Fig S4 (off-target controls)"],
        ),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    },
    {
      name: "short notes with isotopes and links",
      doc: doc(
        h2("Paper details", "paper_details"),
        h2("Methods"),
        ul(["Single-particle cryo-EM at 3.1 Å"], ["¹³C-glucose tracing, 2 h"]),
        p(
          "Pairs with ",
          link("Lee et al. 2023", "https://doi.org/10.1016/j.cell.2023.01.001"),
          " (see ",
          pageChip(4),
          ").",
        ),
        blockquote("Structure solved with detergent-solubilized complex; membrane context may change the interface."),
        h2("Key findings"),
        finding("F1", "A docking helix", ["An amphipathic helix in PINK1 binds TOM20 directly"]),
        finding("F2", "", [b("Neurons"), " too"]),
        h2("Personal notes"),
        p(text("p < 0.05", "italic"), ", n = 3 · ~2× faster · 5–10 µM · [Ca2+]i rises"),
        h2("Tags", "tags"),
      ),
    },
    { name: "blank", doc: doc({ type: "paragraph", content: [] }) },
    { name: "empty", doc: doc() },
  ];
}
