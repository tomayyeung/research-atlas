/**
 * Realistic-looking demo PDFs for the seed script (scripts/seed.ts): Letter pages, a title page
 * with the abstract, two justified columns of 10pt text under standalone section headings
 * (Introduction, Results, Discussion, Methods, References), figures with "Figure N." captions and
 * page numbers. The text is deterministic filler on the paper's topic; every seeded highlight's
 * quote is placed verbatim on its page, under its section, so the viewer can find it by its text.
 *
 * Fictional content throughout, like the rest of the seed data.
 */
import { createElement as h, type ReactElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Document, Font, Image, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ExtractedPdf } from "../src/lib/pdf/extract-core";

export type SeedPdfPaper = {
  title: string;
  /** [given, family] */
  authors: [string, string][];
  journal: string;
  volume?: string;
  issue?: string;
  pages?: string;
  published: string;
  doi: string;
  /** [type, name] as in the seed's tags (topic, gene, pathway, organism, technique). */
  tags: [string, string][];
  figures: { label: string; caption: string; imagePath: string; page?: number; source?: "main" | "supplement" }[];
  highlights: { page: number; quote: string; section: string }[];
  /** Total pages; by default 8–12, enough to fit every referenced page. */
  pageCount?: number;
};

// ---------------------------------------------------------------------------
// Fonts and page geometry
// ---------------------------------------------------------------------------

const FAMILY = "SeedPaper";
const FONT_DIR = join(process.cwd(), "src/lib/export/fonts");

function registerFonts() {
  if (Font.getRegisteredFontFamilies().includes(FAMILY)) return;
  // Noto Sans covers Greek and the typographic characters the demo text uses (β, µ, –, ’, ±, °).
  Font.register({
    family: FAMILY,
    fonts: [
      { src: join(FONT_DIR, "NotoSans-Regular.ttf"), fontWeight: 400 },
      { src: join(FONT_DIR, "NotoSans-Italic.ttf"), fontWeight: 400, fontStyle: "italic" },
      { src: join(FONT_DIR, "NotoSans-SemiBold.ttf"), fontWeight: 600 },
      { src: join(FONT_DIR, "NotoSans-SemiBoldItalic.ttf"), fontWeight: 600, fontStyle: "italic" },
    ],
  });
  // Never hyphenate or break inside a word (not even after a hyphen): quotes must survive text
  // extraction verbatim, and PDF.js can't tell a soft line-end hyphen from "iPSC-derived".
  Font.registerHyphenationCallback((word) => [word]);
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 54;
const MARGIN_TOP = 66;
const MARGIN_BOTTOM = 62;
const GUTTER = 20;
const COLUMN_W = (PAGE_W - 2 * MARGIN_X - GUTTER) / 2;
const BODY_SIZE = 10;
const LINE = 13.2; // 10pt at 1.32
const PARA_GAP = 5;
/** Characters per justified body line (conservative, so columns never overflow). */
const CHARS_PER_LINE = 41;
/** Usable body height on a page. */
const BODY_H = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM;
const FIGURE_W = 330;
const FIGURE_H = FIGURE_W / 1.6;

// ---------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------

function hash(text: string): number {
  let h1 = 2166136261;
  for (let i = 0; i < text.length; i++) h1 = Math.imul(h1 ^ text.charCodeAt(i), 16777619);
  return h1 >>> 0;
}

function rng(seed: number) {
  let a = seed;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
  };
}
type Rng = ReturnType<typeof rng>;

// ---------------------------------------------------------------------------
// Topic vocabulary from the paper's tags and title
// ---------------------------------------------------------------------------

type Lexicon = { entities: string[]; processes: string[]; techniques: string[]; model: string; figures: string[] };

const TECHNIQUES: Record<string, string> = {
  confocal: "confocal microscopy",
  "live imaging": "live-cell imaging",
  "crispr screen": "pooled CRISPR screening",
  "cryo-em": "single-particle cryo-EM",
  "scrna-seq": "single-cell RNA sequencing",
  "in situ hybridization": "whole-mount in situ hybridization",
  rnai: "RNAi knockdown",
  organoids: "organoid culture",
  metabolomics: "stable-isotope metabolomics",
  "mass spectrometry": "quantitative mass spectrometry",
  "spatial transcriptomics": "spatial transcriptomics",
};

const MODELS: Record<string, string> = {
  human: "human cells",
  mouse: "mice",
  planarian: "planarians",
};

/** Lower-case a tag for use mid-sentence, keeping proper nouns and gene-like names. */
function midSentence(tag: string): string {
  const first = tag.split(/\s+/)[0]!;
  if (/[A-Z].*[A-Z0-9]/.test(first) || /^(Parkinson|Wnt|Notch)/.test(first)) return tag;
  return tag.charAt(0).toLowerCase() + tag.slice(1);
}

function lexicon(paper: SeedPdfPaper): Lexicon {
  const of = (type: string) => paper.tags.filter(([t]) => t === type).map(([, name]) => name);
  const titleGenes = paper.title.split(/[\s/–:,]+/).filter((w) => /^[A-Za-z]*[A-Z][A-Za-z]*\d[A-Za-z0-9]*$/.test(w));
  const entities = [...new Set([...of("gene"), ...titleGenes])];
  const processes = [...of("topic").filter((t) => t !== "Review"), ...of("pathway")].map(midSentence);
  const techniques = of("technique").map((t) => TECHNIQUES[t.toLowerCase()] ?? midSentence(t));
  const organism = of("organism")[0];
  return {
    entities: entities.length ? entities : ["the regulatory complex"],
    processes: processes.length ? processes : ["the stress response"],
    techniques: techniques.length ? techniques : ["quantitative imaging", "immunoblotting"],
    model: (organism && MODELS[organism.toLowerCase()]) ?? "cultured cells",
    figures: paper.figures
      .filter((f) => f.source !== "supplement")
      .map((f) => figureName(f.label))
      .sort(),
  };
}

/** "Fig 2B" → "Figure 2B"; "Fig S4" → "Figure S4". */
function figureName(label: string) {
  return `Figure ${label.replace(/^fig(?:ure)?\.?\s*/i, "")}`;
}

// ---------------------------------------------------------------------------
// Filler sentences
// ---------------------------------------------------------------------------

const INTRO = [
  "{P} is a central quality-control program that allows cells to adapt to changing metabolic demands.",
  "Defects in {p} have been linked to a broad range of degenerative and metabolic disorders, yet the underlying mechanisms remain incompletely understood.",
  "Over the past decade, genetic and biochemical studies have identified {E} as a key node in this process.",
  "Previous work established that {E} activity is tightly regulated by its subcellular localization and by post-translational modification.",
  "How these signals are integrated in intact tissues, however, is still debated.",
  "Most of what is known about {p} comes from studies in immortalized cell lines under acute and often non-physiological stress.",
  "Whether the same principles apply in {M} has not been tested systematically.",
  "Several models have been proposed to explain how {E} is recruited to its site of action, but they make conflicting predictions.",
  "A major obstacle has been the lack of tools to measure {p} quantitatively and with high temporal resolution.",
  "Recent advances in {T} now make it possible to address these questions at scale.",
  "We reasoned that an unbiased approach would reveal regulators that were missed by candidate-based studies.",
  "The relative contribution of each pathway is likely to depend on cell type, developmental stage and nutrient status.",
  "Understanding this regulation is therefore important both for basic cell biology and for the design of targeted therapies.",
  "In addition, the kinetics of the response have rarely been measured in the same cells over time.",
];

const INTRO_CLOSE = [
  "Here, we combined {T} with targeted genetic perturbations to dissect the regulation of {p} in {M}.",
  "Our results identify new components of the pathway and suggest a revised model for how {E} is controlled.",
];

const RESULTS = [
  "To test this idea, we first established conditions under which {p} could be measured reproducibly in {M}.",
  "As expected, depletion of {E} strongly reduced the response, confirming the specificity of the assay ({F}).",
  "Quantification across {n} independent experiments showed a {pct}% decrease relative to non-targeting controls.",
  "We next asked whether this effect depended on the catalytic activity of {E}.",
  "Time-course experiments revealed that the effect became detectable within {n} hours and persisted for at least 24 hours.",
  "Importantly, overall protein levels were unchanged, arguing against a general defect in synthesis or turnover.",
  "These observations were confirmed with independent reagents targeting different regions of each transcript.",
  "Using {T}, we observed a {fold}-fold enrichment of {E} at the relevant compartment ({F}).",
  "In contrast, cells lacking {E2} showed no significant difference from controls (p > 0.05).",
  "Rescue with the wild-type protein fully restored the phenotype, whereas a truncated variant did not.",
  "Together, these data indicate that {E} acts upstream of the measured response rather than in parallel to it.",
  "To exclude off-target effects, we repeated the key experiments in a second, independently derived cell line.",
  "The magnitude of the effect scaled with the dose and duration of the stimulus ({F}).",
  "Statistical analysis confirmed that the difference was robust across biological replicates (n = {n}).",
  "We therefore focused on the strongest candidates for follow-up experiments.",
  "Notably, the response was preserved in {M}, suggesting that it is not an artifact of the culture system.",
  "Conversely, overexpression of {E} was sufficient to enhance the response under basal conditions.",
  "This difference was not explained by changes in cell size, proliferation or viability.",
  "A similar trend was observed when the analysis was restricted to the brightest {pct}% of cells.",
  "We confirmed these results by an orthogonal readout based on {T}.",
];

const DISCUSSION = [
  "In this study, we provide evidence that {E} is a central regulator of {p}.",
  "Our findings extend previous models by showing that regulation occurs at an earlier step than previously appreciated.",
  "An important question is how the signal is transmitted from the initial trigger to the downstream machinery.",
  "One possibility is that {E} serves as a scaffold that concentrates other factors at the site of action.",
  "Alternatively, it may act indirectly by modulating the local metabolic environment.",
  "Several limitations of our study should be noted.",
  "First, most experiments were performed under acute perturbations that may not reflect chronic disease states.",
  "Second, although we validated the main hits in {M}, the extent to which they operate in vivo remains to be established.",
  "Future work combining {T} with genetic models will be needed to resolve these questions.",
  "Despite these caveats, our data establish a framework for understanding how cells tune {p} to their needs.",
  "Targeting this regulatory step could offer new opportunities for therapeutic intervention.",
  "It will also be interesting to determine whether the same logic applies to related pathways.",
];

const METHODS: [string, string[]][] = [
  [
    "Cell culture.",
    [
      "Cells were maintained in DMEM supplemented with 10% fetal bovine serum, 2 mM glutamine and penicillin–streptomycin at 37 °C and 5% CO2.",
      "All lines were tested regularly for mycoplasma contamination and authenticated by short tandem repeat profiling.",
      "Where indicated, cells were treated with the compounds listed in the key resources table for the times shown.",
    ],
  ],
  [
    "Genetic perturbations.",
    [
      "Guide RNAs were cloned into lentiCRISPRv2 and delivered by lentiviral transduction at a low multiplicity of infection.",
      "Transduced cells were selected with puromycin (2 µg/ml) for {n} days before analysis.",
      "Knockout efficiency was verified by immunoblotting and by sequencing of the targeted locus.",
    ],
  ],
  [
    "Microscopy.",
    [
      "For imaging, cells were seeded on glass-bottom dishes and fixed with 4% paraformaldehyde for 15 min at room temperature.",
      "Images were acquired with a 63× oil immersion objective and processed identically across conditions.",
      "At least {n} fields per condition were analyzed with automated segmentation in Fiji.",
    ],
  ],
  [
    "Immunoblotting.",
    [
      "Proteins were separated by SDS–PAGE, transferred to nitrocellulose membranes and detected with HRP-conjugated secondary antibodies.",
      "Band intensities were quantified in Fiji and normalized to the loading control.",
    ],
  ],
  [
    "Lentivirus production.",
    [
      "Lentiviral particles were produced in HEK293T cells by co-transfection with psPAX2 and pMD2.G packaging plasmids.",
      "Supernatants were collected after 48 and 72 h, filtered through 0.45 µm membranes and stored at −80 °C.",
    ],
  ],
  [
    "Flow cytometry.",
    [
      "Cells were trypsinized, washed in PBS containing 2% serum and analyzed on a four-laser cytometer.",
      "At least 10,000 events were recorded per sample, and gates were set on untransduced controls.",
    ],
  ],
  [
    "RNA extraction and qPCR.",
    [
      "Total RNA was isolated with a column-based kit and reverse transcribed with random hexamers.",
      "Transcript levels were measured in technical triplicates and normalized to two reference genes.",
    ],
  ],
  [
    "Statistical analysis.",
    [
      "Data are presented as mean ± s.d. unless stated otherwise.",
      "Significance was assessed with two-tailed Student’s t-tests or one-way ANOVA with Tukey’s correction.",
      "No statistical methods were used to predetermine sample size, and the investigators were blinded to group allocation during analysis.",
    ],
  ],
];

const SUBHEADINGS = [
  "An unbiased approach identifies regulators of {p}",
  "{E} is required for a full response",
  "Loss of {E} uncouples the response from its trigger",
  "The effect is conserved in {M}",
  "Catalytic activity is required for rescue",
  "Dose and timing shape the response",
];

const CAPTION_TAILS = [
  "Representative images from {n} independent experiments.",
  "Data are mean ± s.d.; each dot is one biological replicate.",
  "Scale bar, 10 µm.",
  "Quantification is shown on the right.",
];

const ABSTRACT_RESULT = [
  "Using {T}, we show that {E} is required for a full response in {M}.",
  "Loss of {E} reduced the response by {pct}%, whereas its overexpression was sufficient to enhance it.",
];

const FAMILIES = [
  "Andersen",
  "Baptiste",
  "Chen",
  "Delgado",
  "Eriksen",
  "Fujita",
  "García",
  "Haddad",
  "Ivanova",
  "Jensen",
  "Kim",
  "Laurent",
  "Mensah",
  "Nakamura",
  "Olsen",
  "Petrov",
  "Quinn",
  "Rossi",
  "Sato",
  "Tanaka",
  "Uddin",
  "Varga",
  "Wright",
  "Xu",
  "Yilmaz",
  "Zhang",
];
const JOURNALS = [
  "Cell",
  "Nature",
  "Science",
  "eLife",
  "Mol. Cell",
  "Nat. Cell Biol.",
  "J. Cell Biol.",
  "EMBO J.",
  "Dev. Cell",
  "PLoS Biol.",
];
const REF_TITLES = [
  "{E} controls {p} in {M}",
  "Mechanisms of {p}: a quantitative view",
  "Regulation of {E} by post-translational modification",
  "A resource for studying {p} with {T}",
  "Spatial control of {p}",
  "Feedback between {E} and cellular metabolism",
  "Genetic dissection of {p}",
  "Kinetics of {p} in single cells",
];

type Fill = (template: string) => string;

function filler(lex: Lexicon, r: Rng): Fill {
  return (template) =>
    template
      .replace(/\{P\}/g, () => {
        const p = r.pick(lex.processes);
        return p.charAt(0).toUpperCase() + p.slice(1);
      })
      .replace(/\{p\}/g, () => r.pick(lex.processes))
      .replace(/\{E2\}/g, () => r.pick(lex.entities.length > 1 ? lex.entities.slice(1) : lex.entities))
      .replace(/\{E\}/g, () => lex.entities[0]!)
      .replace(/\{T\}/g, () => r.pick(lex.techniques))
      .replace(/\{M\}/g, () => lex.model)
      .replace(/\{F\}/g, () => (lex.figures.length ? r.pick(lex.figures) : "Figure 1"))
      .replace(/\{n\}/g, () => String(r.int(3, 8)))
      .replace(/\{pct\}/g, () => String(r.int(18, 72)))
      .replace(/\{fold\}/g, () => (1.5 + r.int(0, 30) / 10).toFixed(1));
}

/** Sentences drawn from `pool` without immediate repeats. */
function sentences(pool: readonly string[], count: number, fill: Fill, r: Rng): string[] {
  const out: string[] = [];
  let last = -1;
  for (let i = 0; i < count; i++) {
    let k = r.int(0, pool.length - 1);
    if (k === last) k = (k + 1) % pool.length;
    last = k;
    out.push(fill(pool[k]!));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Page plan
// ---------------------------------------------------------------------------

type Block =
  | { kind: "heading"; text: string }
  | { kind: "subheading"; text: string }
  | { kind: "para"; text: string; lead?: string }
  | { kind: "ref"; text: string };

type PagePlan = { page: number; figures: SeedPdfPaper["figures"]; columns: [Block[], Block[]] };

const lines = (chars: number) => Math.ceil(chars / CHARS_PER_LINE);
function cost(b: Block): number {
  switch (b.kind) {
    case "heading":
      return 2.4;
    case "subheading":
      return lines(b.text.length * 1.1) + 0.6;
    case "para":
      return lines(b.text.length + (b.lead?.length ?? 0)) + PARA_GAP / LINE;
    case "ref":
      return Math.ceil(b.text.length / 52) * 0.8 + 0.25;
  }
}

type Section = "Introduction" | "Results" | "Discussion" | "Methods" | "References";

/** Which section each page starts in, and where sections begin (always at the top of a page, except Introduction). */
function sectionStarts(paper: SeedPdfPaper, pageCount: number) {
  const pagesOf = (section: string) => paper.highlights.filter((x) => x.section === section).map((x) => x.page);
  const introMax = Math.max(1, ...pagesOf("Introduction"));
  const results = Math.max(2, introMax + 1);
  const resultsRefs = [...pagesOf("Results"), ...paper.figures.map((f) => f.page ?? 0)];
  const discussionHits = pagesOf("Discussion");
  let discussion = Math.max(Math.max(results, ...resultsRefs) + 1, Math.round(pageCount * 0.7));
  if (discussionHits.length) discussion = Math.min(discussion, Math.min(...discussionHits));
  const methods = Math.min(Math.max(discussion, ...discussionHits) + 1, pageCount - 1);
  return { results, discussion, methods, references: pageCount };
}

function sectionOf(page: number, starts: ReturnType<typeof sectionStarts>): Section {
  if (page >= starts.references) return "References";
  if (page >= starts.methods) return "Methods";
  if (page >= starts.discussion) return "Discussion";
  if (page >= starts.results) return "Results";
  return "Introduction";
}

function pageCountFor(paper: SeedPdfPaper, r: Rng) {
  if (paper.pageCount) return paper.pageCount;
  const referenced = Math.max(1, ...paper.highlights.map((x) => x.page), ...paper.figures.map((f) => f.page ?? 0));
  return Math.max(r.int(8, 12), referenced + 3);
}

function citationOf(paper: SeedPdfPaper) {
  const family = paper.authors[0]?.[1] ?? "Anonymous";
  return paper.authors.length > 2
    ? `${family} et al.`
    : paper.authors.length === 2
      ? `${family} and ${paper.authors[1]![1]}`
      : family;
}

function abstractText(fill: Fill, r: Rng) {
  return [
    fill(INTRO[0]!),
    fill(INTRO[r.int(5, 8)]!),
    fill(INTRO_CLOSE[0]!),
    ...ABSTRACT_RESULT.map(fill),
    fill(DISCUSSION[r.int(9, 10)]!),
  ].join(" ");
}

/** Fill a column to `budget` lines with paragraphs of `pool` sentences, starting with `head`. */
function fillColumn(head: Block[], budget: number, pool: readonly string[], fill: Fill, r: Rng): Block[] {
  const blocks = [...head];
  let used = blocks.reduce((n, b) => n + cost(b), 0);
  for (;;) {
    const para: Block = { kind: "para", text: sentences(pool, r.int(3, 5), fill, r).join(" ") };
    if (used + cost(para) > budget) {
      // Top up with a short paragraph if there's room for at least three lines.
      const room = Math.floor(budget - used - PARA_GAP / LINE);
      if (room >= 3) {
        let text = "";
        for (const s of sentences(pool, 6, fill, r)) {
          if (lines((text ? text.length + 1 : 0) + s.length) > room) break;
          text = text ? `${text} ${s}` : s;
        }
        if (text) blocks.push({ kind: "para", text });
      }
      return blocks;
    }
    blocks.push(para);
    used += cost(para);
  }
}

function quotePara(quote: string, pool: readonly string[], fill: Fill, r: Rng): Block {
  const before = sentences(pool, r.int(1, 2), fill, r);
  const after = sentences(pool, r.int(1, 2), fill, r);
  return { kind: "para", text: [...before, quote, ...after].join(" ") };
}

function references(paper: SeedPdfPaper, lex: Lexicon, fill: Fill, r: Rng, count: number): Block[] {
  const year = Number(paper.published.slice(0, 4));
  return Array.from({ length: count }, (_, i) => {
    const a = r.pick(FAMILIES);
    const b = r.pick(FAMILIES.filter((f) => f !== a));
    const initials = () => `${String.fromCharCode(65 + r.int(0, 25))}.`;
    const title = fill(r.pick(REF_TITLES));
    const refYear = year - r.int(1, 18);
    const volume = r.int(12, 190);
    const first = r.int(100, 2400);
    return {
      kind: "ref" as const,
      text: `${i + 1}. ${a}, ${initials()}, ${b}, ${initials()}, et al. (${refYear}). ${title.charAt(0).toUpperCase()}${title.slice(1)}. ${r.pick(JOURNALS)} ${volume}, ${first}–${first + r.int(8, 16)}.`,
    };
  });
}

function planPages(paper: SeedPdfPaper) {
  const r = rng(hash(paper.title));
  const lex = lexicon(paper);
  const fill = filler(lex, r);
  const pageCount = pageCountFor(paper, r);
  const starts = sectionStarts(paper, pageCount);
  const methodsHeading = r.next() < 0.5 ? "Materials and methods" : "Methods";

  const titleLines = Math.ceil(paper.title.length / 52);
  const abstract = abstractText(fill, r);
  const firstPageTop = 70 + titleLines * 22 + 34 + Math.ceil(abstract.length / 100) * 13 + 40;

  const plans: PagePlan[] = [];
  let methodIndex = 0;
  let subheadingIndex = r.int(0, SUBHEADINGS.length - 1);

  for (let page = 1; page <= pageCount; page++) {
    const section = sectionOf(page, starts);
    const figures = paper.figures.filter((f) => f.page === page).slice(0, 2);
    let height = BODY_H - (page === 1 ? firstPageTop : 0) - figures.length * (FIGURE_H + 52);
    height = Math.max(height, 8 * LINE);
    const budget = Math.floor(height / LINE) - 1;
    const quotes = paper.highlights.filter((x) => x.page === page).map((x) => x.quote);
    const startsHere =
      (section === "Introduction" && page === 1) ||
      (section === "Results" && page === starts.results) ||
      (section === "Discussion" && page === starts.discussion) ||
      (section === "Methods" && page === starts.methods) ||
      section === "References";

    const pool = section === "Introduction" ? INTRO : section === "Discussion" ? DISCUSSION : RESULTS;
    const heading: Block[] = startsHere
      ? [{ kind: "heading", text: section === "Methods" ? methodsHeading : section }]
      : [];

    if (section === "References") {
      const refs = references(paper, lex, fill, r, Math.max(16, Math.floor(budget * 0.9)));
      const half = Math.ceil(refs.length / 2);
      plans.push({ page, figures, columns: [[...heading, ...refs.slice(0, half)], refs.slice(half)] });
      continue;
    }

    if (section === "Methods") {
      const column = (head: Block[]) => {
        const blocks = [...head];
        let used = blocks.reduce((n, b) => n + cost(b), 0);
        for (;;) {
          const [lead, pool] = METHODS[methodIndex % METHODS.length]!;
          const block: Block = { kind: "para", lead, text: pool.map(fill).join(" ") };
          if (used + cost(block) > budget) return blocks;
          blocks.push(block);
          used += cost(block);
          methodIndex += 1;
        }
      };
      const colA = column(heading);
      const colB = column([]);
      // Quotes from the Methods section go first in the columns.
      quotes.forEach((q, i) =>
        (i % 2 === 0 ? colA : colB).splice(i % 2 === 0 ? heading.length : 0, 0, quotePara(q, RESULTS, fill, r)),
      );
      plans.push({ page, figures, columns: [colA, colB] });
      continue;
    }

    const headA: Block[] = [...heading];
    if (section === "Results" && (page === starts.results || page % 2 === 1)) {
      headA.push({ kind: "subheading", text: fill(SUBHEADINGS[subheadingIndex++ % SUBHEADINGS.length]!) });
    }
    // Quotes sit near the top of a column so they are never pushed past its end.
    const headB: Block[] = [];
    quotes.forEach((q, i) => (i % 2 === 0 ? headA : headB).push(quotePara(q, pool, fill, r)));
    if (section === "Introduction" && page === starts.results - 1) {
      // Close the introduction with the "Here, we…" paragraph at the end of the second column.
      const colA = fillColumn(headA, budget, pool, fill, r);
      const close: Block = { kind: "para", text: INTRO_CLOSE.map(fill).join(" ") };
      const colB = fillColumn(headB, budget - cost(close), pool, fill, r);
      plans.push({ page, figures, columns: [colA, [...colB, close]] });
      continue;
    }
    plans.push({
      page,
      figures,
      columns: [fillColumn(headA, budget, pool, fill, r), fillColumn(headB, budget, pool, fill, r)],
    });
  }
  return { plans, pageCount, abstract, fill, r };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const INK = "#1b1f23";
const MUTED = "#5f6b76";
const RULE = "#c9d0d6";
const ACCENT = "#1f5f8b";

function blockElement(b: Block, key: number): ReactElement {
  switch (b.kind) {
    case "heading":
      return h(
        Text,
        { key, style: { fontSize: 11.5, fontWeight: 600, color: ACCENT, marginTop: 4, marginBottom: 7 } },
        b.text,
      );
    case "subheading":
      return h(Text, { key, style: { fontSize: 10, fontWeight: 600, marginBottom: 4, lineHeight: 1.3 } }, b.text);
    case "para":
      return h(
        Text,
        {
          key,
          style: { fontSize: BODY_SIZE, lineHeight: LINE / BODY_SIZE, textAlign: "justify", marginBottom: PARA_GAP },
        },
        ...(b.lead ? [h(Text, { key: "lead", style: { fontWeight: 600 } }, `${b.lead} `)] : []),
        b.text,
      );
    case "ref":
      return h(
        Text,
        { key, style: { fontSize: 7.6, lineHeight: 1.35, color: INK, marginBottom: 3, textAlign: "left" } },
        b.text,
      );
  }
}

function figureElement(figure: SeedPdfPaper["figures"][number], tail: string, key: number): ReactElement {
  return h(
    View,
    { key, style: { marginBottom: 14, alignItems: "center" } },
    h(Image, {
      src: { data: readFileSync(figure.imagePath), format: "png" },
      style: { width: FIGURE_W, height: FIGURE_H, objectFit: "cover" },
    }),
    h(
      Text,
      { style: { fontSize: 8.4, lineHeight: 1.35, marginTop: 6, width: PAGE_W - 2 * MARGIN_X, color: INK } },
      h(Text, { style: { fontWeight: 600 } }, `${figureName(figure.label)}. ${figure.caption}. `),
      tail,
    ),
  );
}

function runningHead(paper: SeedPdfPaper, page: number): ReactElement {
  const date = new Date(`${paper.published}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const volume = [paper.volume, paper.pages].filter(Boolean).join(", ");
  const left = [paper.journal, volume, date].filter(Boolean).join(" · ");
  return h(
    View,
    {
      fixed: true,
      style: {
        position: "absolute",
        top: 30,
        left: MARGIN_X,
        right: MARGIN_X,
        flexDirection: "row",
        justifyContent: "space-between",
        borderBottomWidth: 0.5,
        borderBottomColor: RULE,
        paddingBottom: 4,
      },
    },
    h(Text, { style: { fontSize: 7.5, color: MUTED } }, page === 1 ? left : citationOf(paper)),
    h(Text, { style: { fontSize: 7.5, color: MUTED } }, page === 1 ? "Article" : paper.journal),
  );
}

function titleBlock(paper: SeedPdfPaper, abstract: string): ReactElement {
  const names = paper.authors.map(([given, family]) => `${given} ${family}`);
  const authors = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return h(
    View,
    { style: { marginBottom: 14 } },
    h(Text, { style: { fontSize: 9, fontWeight: 600, color: ACCENT, marginBottom: 6 } }, paper.journal),
    h(Text, { style: { fontSize: 17, fontWeight: 600, lineHeight: 1.25, marginBottom: 8 } }, paper.title),
    h(Text, { style: { fontSize: 9.5, lineHeight: 1.35, marginBottom: 4 } }, authors),
    h(
      Text,
      { style: { fontSize: 7.8, color: MUTED, marginBottom: 10 } },
      `Department of Cell Biology, Example Institute of Science · https://doi.org/${paper.doi}`,
    ),
    h(
      View,
      { style: { backgroundColor: "#f1f4f6", paddingVertical: 9, paddingHorizontal: 11 } },
      h(Text, { style: { fontSize: 10, fontWeight: 600, marginBottom: 4 } }, "Abstract"),
      h(Text, { style: { fontSize: 9.4, lineHeight: 1.38, textAlign: "justify" } }, abstract),
    ),
  );
}

function pageElement(paper: SeedPdfPaper, plan: PagePlan, abstract: string, tails: string[]): ReactElement {
  const children: ReactNode[] = [runningHead(paper, plan.page)];
  if (plan.page === 1) children.push(h(View, { key: "title" }, titleBlock(paper, abstract)));
  plan.figures.forEach((f, i) => children.push(figureElement(f, tails[i] ?? "", 100 + i)));
  children.push(
    h(
      View,
      { key: "cols", style: { flexDirection: "row", justifyContent: "space-between", flexGrow: 1 } },
      ...plan.columns.map((blocks, i) => h(View, { key: i, style: { width: COLUMN_W } }, ...blocks.map(blockElement))),
    ),
  );
  children.push(
    h(
      Text,
      {
        key: "folio",
        fixed: true,
        style: { position: "absolute", bottom: 30, left: 0, right: 0, textAlign: "center", fontSize: 8, color: MUTED },
      },
      String(plan.page),
    ),
  );
  return h(
    Page,
    {
      key: plan.page,
      size: "LETTER",
      wrap: false,
      style: {
        fontFamily: FAMILY,
        color: INK,
        paddingTop: MARGIN_TOP,
        paddingBottom: MARGIN_BOTTOM,
        paddingHorizontal: MARGIN_X,
      },
    },
    ...children,
  );
}

/** Render the paper's demo PDF. */
export async function renderSeedPdf(paper: SeedPdfPaper): Promise<Uint8Array> {
  registerFonts();
  const { plans, abstract, fill, r } = planPages(paper);
  const pages = plans.map((plan) =>
    pageElement(
      paper,
      plan,
      abstract,
      plan.figures.map(() => fill(r.pick(CAPTION_TAILS))),
    ),
  );
  const document = h(
    Document,
    { title: paper.title, author: paper.authors.map(([g, f]) => `${g} ${f}`).join(", "), subject: paper.journal },
    ...pages,
  );
  // renderToBuffer's type expects a <Document> element; createElement returns a plain ReactElement.
  const buffer = await renderToBuffer(document as Parameters<typeof renderToBuffer>[0]);
  return new Uint8Array(buffer);
}

const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Problems with an extracted demo PDF: a highlight quote missing from its page, or sitting under
 * a different section heading than the seed says. Empty when everything lines up.
 */
export function checkSeedPdf(paper: SeedPdfPaper, extracted: ExtractedPdf): string[] {
  const problems: string[] = [];
  for (const hl of paper.highlights) {
    const page = extracted.pages.find((p) => p.page === hl.page);
    const text = normalize(page?.text ?? "");
    const at = text.indexOf(normalize(hl.quote));
    if (!page || at < 0) {
      problems.push(`p. ${hl.page}: quote not found: "${hl.quote.slice(0, 60)}…"`);
      continue;
    }
    // The last heading before the quote: on this page (above it in reading order), else earlier pages.
    let label: string | null = null;
    for (const p of extracted.pages.filter((x) => x.page <= hl.page)) {
      for (const heading of p.headings) {
        if (p.page < hl.page) label = heading.label;
        else {
          const i = text.indexOf(heading.label);
          if (i >= 0 && i < at) label = heading.label;
        }
      }
    }
    if (label !== hl.section) problems.push(`p. ${hl.page}: quote is under "${label}", expected "${hl.section}"`);
  }
  return problems;
}
