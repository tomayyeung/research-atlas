/**
 * Seed a demo account with ~12 sample papers (brief §9, M0), most with a generated demo PDF
 * (scripts/seed-pdf.ts) whose page text is extracted and stored like an uploaded one.
 *
 *   pnpm seed            # requires `supabase start` and .env.local
 *
 * Idempotent: deletes and recreates the demo user (and their Storage files) every run.
 * All paper titles, authors, DOIs and notes are fictional placeholder content.
 */
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "../src/lib/db/database.types";
import {
  b,
  code,
  doc,
  figure,
  finding,
  footnote,
  h2,
  h3,
  i,
  ol,
  p,
  paperQuote,
  table,
  tasks,
  templateDoc,
  ul,
} from "../src/lib/notes/builders";
import { deriveNotes } from "../src/lib/notes/derive";
import type { NotesDoc } from "../src/lib/notes/schema";
import { extractPdf } from "../src/lib/pdf/extract-core";
import { checkSeedPdf, renderSeedPdf } from "./seed-pdf";

config({ path: ".env.local" });

export const DEMO_EMAIL = "demo@researchatlas.local";
export const DEMO_PASSWORD = "research-atlas-demo";
/** The demo address before the app was renamed to Research Atlas; removed on reseed so it doesn't linger. */
const LEGACY_DEMO_EMAILS = ["demo@paperstorage.local"];
const DEMO_NAME = "Sam Rivera";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY. Copy .env.example to .env.local.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url) && process.env.SEED_ALLOW_REMOTE !== "1") {
  console.error(`Refusing to seed a non-local Supabase (${url}). Set SEED_ALLOW_REMOTE=1 to override.`);
  process.exit(1);
}

const admin = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const COVERS = join(process.cwd(), "supabase/seed-assets/covers");

/** The demo account's tag types (new accounts only get Topic; the demo shows the full palette). */
const TAG_TYPES = {
  topic: { name: "Topic", color: "gray" },
  gene: { name: "Gene", color: "blue" },
  pathway: { name: "Pathway", color: "amber" },
  organism: { name: "Organism", color: "violet" },
  technique: { name: "Technique", color: "teal" },
} as const satisfies Record<string, { name: string; color: Database["public"]["Enums"]["tag_color"] }>;
type TagType = keyof typeof TAG_TYPES;
type Status = Database["public"]["Enums"]["paper_status"];

type SeedFigure = {
  key: string;
  image: string;
  label: string;
  /** Short title shown on Figures tiles (stored as figures.title). */
  caption: string;
  /** Full figure legend (figures.caption). */
  legend?: string;
  type: string;
  page?: number;
  source?: "main" | "supplement";
  interpretation?: string;
  cover?: boolean;
};

type SeedPaper = {
  title: string;
  authors: [string, string][];
  journal: string;
  volume?: string;
  issue?: string;
  pages?: string;
  published: string;
  doi: string;
  pmid?: string;
  sourceUrl: string;
  status: Status;
  starred?: boolean;
  recommended?: boolean;
  myResearch?: boolean;
  tags: [TagType, string][];
  figures: SeedFigure[];
  highlights?: { page: number; quote: string; section: string }[];
  /** Build the notes from figure ids; null = no notes yet. */
  notes: ((fig: Record<string, string>) => NotesDoc) | null;
  addedDaysAgo: number;
  modifiedMinutesAgo: number;
  /** Pages of the generated demo PDF (default 8–12). */
  pdfPages?: number;
  /** Leave the paper without a PDF (shows the attach state). */
  noPdf?: boolean;
};

const DAY = 24 * 60;

const PAPERS: SeedPaper[] = [
  {
    title: "Genome-wide CRISPR screens identify regulators of PINK1-dependent mitophagy",
    authors: [
      ["Jae-min", "Lee"],
      ["Ngozi", "Okafor"],
      ["Martin", "Brandt"],
      ["Rosa", "Castillo"],
      ["Yi", "Wu"],
      ["Tomás", "Ferreira"],
      ["Hannah", "Steiner"],
      ["Aiko", "Mori"],
      ["Daniel", "Kowalski"],
      ["Priyanka", "Rao"],
      ["Lukas", "Weber"],
      ["Sofia", "Marques"],
    ],
    journal: "Cell",
    volume: "186",
    issue: "12",
    pages: "2541–2558",
    published: "2023-06-08",
    doi: "10.1016/j.cell.2023.04.112",
    pmid: "37301234",
    sourceUrl: "https://www.cell.com/cell/fulltext/S0092-8674(23)00412-2",
    status: "complete",
    starred: true,
    recommended: true,
    tags: [
      ["topic", "Mitophagy"],
      ["topic", "Parkinson’s disease"],
      ["gene", "PINK1"],
      ["gene", "PRKN"],
      ["pathway", "Autophagy"],
      ["organism", "Human"],
      ["technique", "CRISPR screen"],
      ["technique", "Confocal"],
    ],
    figures: [
      {
        key: "f2b",
        image: "confocal",
        label: "Fig 2B",
        caption: "PINK1 on depolarized mitochondria",
        legend:
          "Confocal images of HeLa cells after CCCP (10 µM, 2 h): TOMM20 (green), PINK1 (blue), Parkin puncta (magenta). Scale bar, 10 µm.",
        type: "confocal",
        page: 5,
        cover: true,
        interpretation:
          "PINK1 sits on mitochondria that still look healthy (normal TOMM20 shape), so stabilization isn’t only a response to damage here. Compare with Fig 5 in neurons.",
      },
      {
        key: "f3a",
        image: "bar",
        label: "Fig 3A",
        caption: "Parkin recruitment after CCCP for the top 12 hits",
        legend:
          "Parkin recruitment index after CCCP for the top 12 screen hits; mean ± s.d., n = 3 biological replicates.",
        type: "bar chart",
        page: 7,
        interpretation: "Genes 1–4 carry most of the effect.",
      },
      {
        key: "f4c",
        image: "blot",
        label: "Fig 4C",
        caption: "PINK1 turnover with wild-type vs catalytic-dead rescue",
        legend:
          "Immunoblot of PINK1 after rescue with wild-type or catalytic-dead constructs; actin as loading control.",
        type: "western blot",
        page: 9,
      },
      {
        key: "f5",
        image: "confocal-2",
        label: "Fig 5",
        caption: "Mitophagy in iPSC-derived dopaminergic neurons",
        type: "confocal",
        page: 11,
      },
      {
        key: "f1a",
        image: "schematic",
        label: "Fig 1A",
        caption: "Screen design: FACS sorting on PINK1-GFP",
        legend:
          "A genome-wide knockout pool is treated with CCCP and sorted into PINK1-GFP high and low bins for sequencing.",
        type: "schematic",
        page: 3,
      },
      {
        key: "fs4",
        image: "gel",
        label: "Fig S4",
        caption: "Off-target controls for the top hits",
        type: "gel",
        page: 4,
        source: "supplement",
      },
    ],
    highlights: [
      {
        page: 2,
        section: "Introduction",
        quote:
          "Although PINK1 accumulation is the first committed step of mitophagy, the factors that license its stabilization remain largely unknown.",
      },
      {
        page: 3,
        section: "Results",
        quote:
          "HeLa cells lack detectable endogenous Parkin, so all screens were performed in cells stably expressing YFP-Parkin.",
      },
      {
        page: 4,
        section: "Results",
        quote:
          "Loss of any of the top four hits was sufficient to stabilize PINK1 in the absence of depolarizing agents.",
      },
      {
        page: 9,
        section: "Results",
        quote: "Re-expression of the catalytically inactive mutant failed to restore PINK1 turnover.",
      },
      { page: 11, section: "Results", quote: "The phenotype was conserved in iPSC-derived dopaminergic neurons." },
      {
        page: 14,
        section: "Discussion",
        quote: "Whether these regulators act directly on the TOM complex remains to be determined.",
      },
    ],
    notes: (fig) =>
      doc(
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
            ["Top-12 KO", "HeLa YFP-Parkin", "CCCP 10 µM, 3 h", "Parkin recruitment"],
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
          [fig.f3a!],
        ),
        finding(
          "F2",
          "Stabilization without damage",
          ["PINK1 accumulates on mitochondria without depolarization when the top hit is lost"],
          [fig.f2b!],
        ),
        finding(
          "F3",
          "Catalytic activity matters",
          ["Wild-type but not catalytic-dead rescue restores normal turnover"],
          [fig.f4c!],
        ),
        finding("F4", "Holds in neurons", ["Effect holds in iPSC-derived neurons"], [fig.f5!]),
        h2("Figures & images"),
        figure(
          fig.f3a!,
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
    addedDaysAgo: 41,
    pdfPages: 18,
    modifiedMinutesAgo: 25,
  },
  {
    title: "Cryo-EM structure of the human PINK1–TOM complex on the outer mitochondrial membrane",
    authors: [
      ["Hiroshi", "Tanaka"],
      ["Fiona", "Walsh"],
      ["Dmitri", "Volkov"],
      ["Grace", "Liu"],
      ["Arjun", "Mehta"],
    ],
    journal: "Science",
    volume: "382",
    issue: "6670",
    pages: "556–562",
    published: "2023-11-03",
    doi: "10.1126/science.adh1234",
    sourceUrl: "https://www.science.org/doi/10.1126/science.adh1234",
    status: "in_progress",
    recommended: true,
    tags: [
      ["topic", "Mitophagy"],
      ["topic", "Structural biology"],
      ["gene", "PINK1"],
      ["organism", "Human"],
      ["technique", "Cryo-EM"],
    ],
    figures: [
      {
        key: "f1",
        image: "cryoem",
        label: "Fig 1B",
        caption: "Representative micrograph and 2D classes",
        type: "cryo-EM",
        page: 2,
        cover: true,
      },
      {
        key: "f2",
        image: "schematic",
        label: "Fig 2",
        caption: "Model of PINK1 docking on TOM20/TOM22",
        type: "schematic",
        page: 4,
      },
      {
        key: "f3",
        image: "blot",
        label: "Fig 4A",
        caption: "Interface mutants fail to stabilize PINK1",
        type: "western blot",
        page: 6,
      },
    ],
    highlights: [
      {
        page: 3,
        section: "Results",
        quote: "PINK1 engages TOM20 through a short amphipathic helix that is disordered in the isolated kinase.",
      },
      {
        page: 6,
        section: "Results",
        quote: "Mutating the interface abolished PINK1 accumulation after depolarization.",
      },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("How does PINK1 physically dock on the TOM complex when import stalls?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        ul(["Single-particle cryo-EM at 3.1 Å"], ["Interface mutagenesis in HeLa cells"]),
        h2("Key findings"),
        finding("F1", "A docking helix", ["An amphipathic helix in PINK1 binds TOM20 directly"], [fig.f2!]),
        finding(
          "F2",
          "Interface is required",
          ["Interface mutants fail to accumulate after depolarization"],
          [fig.f3!],
        ),
        h2("Figures & images"),
        figure(fig.f2!, "Model of PINK1 docking. Compare with the licensing step proposed in Lee 2023.", 4),
        h2("Interpretation"),
        h2("Limitations"),
        p("Structure solved with detergent-solubilized complex; membrane context may change the interface."),
        h2("Personal notes"),
        h2("Related research"),
        p("Pairs with Lee et al. 2023 (CRISPR screen for PINK1 regulators)."),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 20,
    modifiedMinutesAgo: DAY + 180,
  },
  {
    title: "Lysosomal arginine sensing tunes mTORC1 activity in nutrient-starved cells",
    authors: [
      ["Ravi", "Patel"],
      ["Chloé", "Martin"],
      ["Samuel", "Adeyemi"],
      ["Ingrid", "Larsen"],
      ["Wei", "Zhang"],
    ],
    journal: "Nature Cell Biology",
    volume: "24",
    issue: "5",
    pages: "701–714",
    published: "2022-05-16",
    doi: "10.1038/s41556-022-00901-x",
    sourceUrl: "https://www.nature.com/articles/s41556-022-00901-x",
    status: "in_progress",
    starred: true,
    tags: [
      ["topic", "Nutrient sensing"],
      ["pathway", "mTOR"],
      ["pathway", "Autophagy"],
      ["gene", "SLC38A9"],
      ["organism", "Human"],
      ["technique", "Live imaging"],
    ],
    figures: [
      {
        key: "f1",
        image: "granules",
        label: "Fig 1E",
        caption: "Lysosomal arginine reporter in starved cells",
        type: "confocal",
        page: 3,
        cover: true,
      },
      {
        key: "f2",
        image: "blot",
        label: "Fig 3C",
        caption: "p-S6K after arginine add-back",
        type: "western blot",
        page: 6,
      },
      {
        key: "f3",
        image: "bar",
        label: "Fig 5B",
        caption: "Autophagy flux with SLC38A9 knockdown",
        type: "bar chart",
        page: 9,
      },
    ],
    highlights: [
      {
        page: 4,
        section: "Results",
        quote: "Arginine efflux from lysosomes preceded mTORC1 reactivation by several minutes.",
      },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("How do lysosomes report arginine levels to mTORC1 when cells are starved?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        ul(["Genetically encoded lysosomal arginine reporter"], ["Starvation / add-back time courses"]),
        h2("Key findings"),
        finding("F1", "Lysosomal efflux first", ["Arginine efflux precedes mTORC1 reactivation"], [fig.f2!]),
        finding("F2", "SLC38A9 required", ["Knockdown blunts reactivation and keeps autophagy flux high"], [fig.f3!]),
        h2("Figures & images"),
        h2("Interpretation"),
        h2("Limitations"),
        h2("Personal notes"),
        tasks([false, "Ask the lab whether the reporter is available"]),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 60,
    modifiedMinutesAgo: 2 * DAY + 300,
  },
  {
    title: "A single-cell atlas of the aging mouse hippocampus reveals microglial state transitions",
    authors: [
      ["Jonas", "Becker"],
      ["Amara", "Nwosu"],
      ["Haruto", "Sato"],
      ["Laura", "Bianchi"],
      ["Felix", "Moreau"],
    ],
    journal: "Neuron",
    volume: "112",
    issue: "3",
    pages: "455–471",
    published: "2024-02-07",
    doi: "10.1016/j.neuron.2024.01.009",
    sourceUrl: "https://www.cell.com/neuron/fulltext/S0896-6273(24)00009-1",
    status: "in_progress",
    myResearch: true,
    tags: [
      ["topic", "Aging"],
      ["topic", "Neuroinflammation"],
      ["gene", "TREM2"],
      ["organism", "Mouse"],
      ["technique", "scRNA-seq"],
    ],
    figures: [
      {
        key: "f1",
        image: "umap",
        label: "Fig 1C",
        caption: "UMAP of 210,000 hippocampal cells across ages",
        type: "scRNA-seq",
        page: 3,
        cover: true,
      },
      {
        key: "f2",
        image: "bar",
        label: "Fig 3D",
        caption: "Fraction of disease-associated microglia by age",
        type: "bar chart",
        page: 7,
      },
      { key: "f3", image: "spatial", label: "Fig 5A", caption: "Spatial validation in CA1", type: "spatial", page: 10 },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("Which microglial states expand with age, and in what order?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        p("10x Chromium on hippocampi at 3, 12, 18 and 24 months; spatial validation with MERFISH."),
        h2("Key findings"),
        finding(
          "F1",
          "A transitional state",
          ["A TREM2-high transitional state appears at 12 months, before DAM"],
          [fig.f1!],
        ),
        finding("F2", "DAM expansion", ["Disease-associated microglia triple between 12 and 24 months"], [fig.f2!]),
        h2("Figures & images"),
        h2("Interpretation"),
        h2("Limitations"),
        h2("Personal notes"),
        p("Directly relevant to our aging cohort. Reuse their marker list for the pilot."),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 14,
    modifiedMinutesAgo: 5 * DAY,
  },
  {
    title: "Spatial transcriptomics maps signaling niches in the developing mouse cortex",
    authors: [
      ["Isabel", "Romero"],
      ["Kwame", "Asante"],
      ["Yuki", "Nakamura"],
      ["Petra", "Novak"],
    ],
    journal: "Nature",
    volume: "628",
    issue: "8008",
    pages: "345–353",
    published: "2024-04-11",
    doi: "10.1038/s41586-024-07211-x",
    sourceUrl: "https://www.nature.com/articles/s41586-024-07211-x",
    status: "in_progress",
    tags: [
      ["topic", "Neurodevelopment"],
      ["pathway", "Notch signaling"],
      ["organism", "Mouse"],
      ["technique", "Spatial transcriptomics"],
    ],
    figures: [
      {
        key: "f1",
        image: "spatial",
        label: "Fig 2A",
        caption: "Niche map at E14.5",
        type: "spatial",
        page: 4,
        cover: true,
      },
      { key: "f2", image: "umap", label: "Fig 1D", caption: "Integrated clusters", type: "scRNA-seq", page: 2 },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("Where in the ventricular zone do Notch-high progenitor niches sit?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        h2("Key findings"),
        finding(
          "F1",
          "Discrete niches",
          ["Notch-high progenitors cluster in discrete periventricular niches"],
          [fig.f1!],
        ),
        finding("F2", "Niches shift", ["Niche positions shift laterally between E12.5 and E16.5"]),
        h2("Figures & images"),
        h2("Interpretation"),
        h2("Limitations"),
        h2("Personal notes"),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 9,
    modifiedMinutesAgo: 7 * DAY,
  },
  {
    title: "Wnt/β-catenin gradients pattern the anterior–posterior axis in planarians",
    authors: [
      ["Elena", "Vásquez"],
      ["Marcus", "Thiel"],
      ["Ana Lucía", "Ortiz"],
      ["Kenji", "Fujimoto"],
    ],
    journal: "eLife",
    volume: "10",
    pages: "e68213",
    published: "2021-09-14",
    doi: "10.7554/elife.68213",
    sourceUrl: "https://elifesciences.org/articles/68213",
    status: "complete",
    starred: true,
    tags: [
      ["topic", "Regeneration"],
      ["pathway", "Wnt signaling"],
      ["organism", "Planarian"],
      ["technique", "In situ hybridization"],
      ["technique", "RNAi"],
    ],
    figures: [
      {
        key: "f1",
        image: "insitu",
        label: "Fig 1C",
        caption: "notum and wnt1 expression after amputation",
        type: "in situ",
        page: 3,
        cover: true,
      },
      { key: "f2", image: "schematic", label: "Fig 2", caption: "Gradient model", type: "schematic", page: 5 },
      {
        key: "f3",
        image: "bar",
        label: "Fig 4B",
        caption: "Head regeneration after β-catenin RNAi",
        type: "bar chart",
        page: 8,
      },
      {
        key: "f4",
        image: "gel",
        label: "Fig S2",
        caption: "RNAi knockdown efficiency",
        type: "gel",
        page: 2,
        source: "supplement",
      },
    ],
    highlights: [
      { page: 5, section: "Results", quote: "Graded β-catenin activity was sufficient to specify posterior identity." },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("Is a β-catenin activity gradient enough to set head-versus-tail identity during regeneration?"),
        h2("Hypothesis & objectives"),
        p("A graded, not binary, β-catenin signal specifies position along the axis."),
        h2("Methods"),
        ul(
          ["Whole-mount in situ hybridization"],
          ["Dose-titrated RNAi"],
          ["Quantitative imaging of nuclear β-catenin"],
        ),
        h2("Key findings"),
        finding(
          "F1",
          "Gradient forms in 48 h",
          ["A posterior-high gradient is re-established within 48 h of amputation"],
          [fig.f1!],
        ),
        finding(
          "F2",
          "Dose sets identity",
          ["Partial knockdown produces intermediate, not mixed, identities"],
          [fig.f3!],
        ),
        finding("F3", "notum is upstream", ["notum expression precedes the gradient at anterior wounds"]),
        h2("Figures & images"),
        figure(fig.f2!, "Gradient model. Clean summary to reuse in lab meeting slides.", 5),
        h2("Interpretation"),
        p("Strong support for positional information encoded as a continuous signal."),
        h2("Limitations"),
        p("RNAi dose is inferred from transcript levels, not protein."),
        h2("Personal notes"),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 75,
    modifiedMinutesAgo: 9 * DAY,
  },
  {
    title: "Parkin-independent mitophagy sustains axonal mitochondria in human iPSC-derived neurons",
    authors: [
      ["Sarah", "O’Neill"],
      ["Mateo", "Rossi"],
      ["Leila", "Farahani"],
      ["Victor", "Lindqvist"],
    ],
    journal: "Journal of Cell Biology",
    volume: "221",
    issue: "10",
    pages: "e202203045",
    published: "2022-10-03",
    doi: "10.1083/jcb.202203045",
    sourceUrl: "https://rupress.org/jcb/article/221/10/e202203045",
    status: "complete",
    tags: [
      ["topic", "Mitophagy"],
      ["pathway", "Autophagy"],
      ["organism", "Human"],
      ["technique", "Live imaging"],
      ["technique", "CRISPR screen"],
    ],
    figures: [
      {
        key: "f1",
        image: "confocal-2",
        label: "Fig 2A",
        caption: "mt-Keima in axons",
        type: "confocal",
        page: 4,
        cover: true,
      },
      {
        key: "f2",
        image: "bar",
        label: "Fig 3C",
        caption: "Mitophagy flux in PRKN-null neurons",
        type: "bar chart",
        page: 6,
      },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("Do neurons need Parkin to clear damaged axonal mitochondria?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        p("Arrayed CRISPR knockouts in iPSC-derived neurons; mt-Keima live imaging in microfluidic chambers."),
        h2("Key findings"),
        finding("F1", "Parkin dispensable", ["Axonal mitophagy continues in PRKN-null neurons"], [fig.f2!]),
        finding("F2", "Receptor-mediated", ["BNIP3L/NIX accounts for most Parkin-independent flux"], [fig.f1!]),
        h2("Figures & images"),
        h2("Interpretation"),
        p("Neurons may lean on receptor-mediated mitophagy more than HeLa models suggest."),
        h2("Limitations"),
        h2("Personal notes"),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 50,
    modifiedMinutesAgo: 12 * DAY,
  },
  {
    title: "TP53 loss rewires nucleotide metabolism in colorectal organoids",
    authors: [
      ["Maya", "Goldberg"],
      ["Oluwaseun", "Bello"],
      ["Carlos", "Ruiz"],
      ["Annika", "Schulz"],
    ],
    journal: "Cancer Cell",
    volume: "40",
    issue: "9",
    pages: "1012–1027",
    published: "2022-09-12",
    doi: "10.1016/j.ccell.2022.08.004",
    sourceUrl: "https://www.cell.com/cancer-cell/fulltext/S1535-6108(22)00374-4",
    status: "complete",
    tags: [
      ["topic", "Cancer metabolism"],
      ["gene", "TP53"],
      ["organism", "Human"],
      ["technique", "Organoids"],
      ["technique", "Metabolomics"],
    ],
    figures: [
      {
        key: "f1",
        image: "gel",
        label: "Fig 1B",
        caption: "TP53 knockout validation",
        type: "gel",
        page: 2,
        cover: true,
      },
      { key: "f2", image: "bar", label: "Fig 3A", caption: "Purine pool sizes", type: "bar chart", page: 6 },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("What metabolic dependencies appear when TP53 is lost early in colorectal tumorigenesis?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        p("Isogenic organoids, ", sup13c(), " tracing and targeted metabolomics."),
        h2("Key findings"),
        finding("F1", "Purine synthesis up", ["De novo purine synthesis rises 2.4-fold"], [fig.f2!]),
        finding("F2", "New dependency", ["TP53-null organoids become sensitive to IMPDH inhibition"]),
        finding("F3", "Reversible", ["Re-expressing TP53 restores baseline flux"]),
        h2("Figures & images"),
        h2("Interpretation"),
        h2("Limitations"),
        p("Organoids lack stroma and immune cells."),
        h2("Personal notes"),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 90,
    modifiedMinutesAgo: 16 * DAY,
  },
  {
    title: "G3BP1 condensates buffer translation during oxidative stress",
    authors: [
      ["Lucía", "Fernández"],
      ["Tobias", "Krüger"],
      ["Nadia", "Haddad"],
      ["Owen", "Price"],
    ],
    journal: "Molecular Cell",
    volume: "81",
    issue: "14",
    pages: "2950–2966",
    published: "2021-07-15",
    doi: "10.1016/j.molcel.2021.05.020",
    sourceUrl: "https://www.cell.com/molecular-cell/fulltext/S1097-2765(21)00420-7",
    status: "draft",
    starred: true,
    tags: [
      ["topic", "Phase separation"],
      ["gene", "G3BP1"],
      ["organism", "Human"],
      ["technique", "Live imaging"],
    ],
    figures: [
      {
        key: "f1",
        image: "granules",
        label: "Fig 1A",
        caption: "G3BP1-GFP granules after arsenite",
        type: "confocal",
        page: 2,
        cover: true,
      },
    ],
    notes: () =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("Do stress granules protect translation, or just store stalled mRNAs?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        h2("Key findings"),
        h2("Figures & images"),
        h2("Interpretation"),
        h2("Limitations"),
        h2("Personal notes"),
        p("Started reading. Come back to the polysome profiles."),
        h2("Related research"),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 30,
    modifiedMinutesAgo: 21 * DAY,
  },
  {
    title: "mTORC1 at the lysosome: a decade of nutrient-sensing mechanisms",
    authors: [
      ["Gabriel", "Sousa"],
      ["Helena", "Kim"],
    ],
    journal: "Cell Metabolism",
    volume: "32",
    issue: "4",
    pages: "528–544",
    published: "2020-10-06",
    doi: "10.1016/j.cmet.2020.09.003",
    sourceUrl: "https://www.cell.com/cell-metabolism/fulltext/S1550-4131(20)30483-1",
    status: "complete",
    recommended: true,
    tags: [
      ["topic", "Nutrient sensing"],
      ["topic", "Review"],
      ["pathway", "mTOR"],
    ],
    figures: [
      {
        key: "f1",
        image: "schematic",
        label: "Fig 1",
        caption: "Nutrient inputs converging on mTORC1",
        type: "schematic",
        page: 2,
        cover: true,
      },
    ],
    notes: (fig) =>
      doc(
        h2("Paper details", "paper_details"),
        h2("Research question"),
        p("Review: how do amino acids, glucose and cholesterol reach mTORC1 at the lysosome?"),
        h2("Hypothesis & objectives"),
        h2("Methods"),
        p("Narrative review."),
        h2("Key findings"),
        finding(
          "F1",
          "Rag GTPases are the hub",
          ["Most amino-acid inputs converge on Rag GTPase nucleotide state"],
          [fig.f1!],
        ),
        finding("F2", "Sensors are compartmentalized", ["Cytosolic and lysosomal sensors report different pools"]),
        finding("F3", "Open questions", ["How sensor outputs are integrated over time is unclear"]),
        h2("Figures & images"),
        h2("Interpretation"),
        h2("Limitations"),
        h2("Personal notes"),
        p("Best overview to give new students."),
        h2("Related research"),
        p("Patel et al. 2022 fills in the arginine branch."),
        h2("Tags", "tags"),
      ),
    addedDaysAgo: 120,
    modifiedMinutesAgo: 30 * DAY,
  },
  {
    title: "Intermittent fasting remodels hepatic autophagy flux in mice",
    authors: [
      ["Noah", "Fischer"],
      ["Zainab", "Ali"],
      ["Elif", "Demir"],
    ],
    journal: "Cell Reports",
    volume: "39",
    issue: "2",
    pages: "110674",
    published: "2022-04-12",
    doi: "10.1016/j.celrep.2022.110674",
    sourceUrl: "https://www.cell.com/cell-reports/fulltext/S2211-1247(22)00431-8",
    status: "draft",
    tags: [
      ["topic", "Metabolism"],
      ["pathway", "Autophagy"],
      ["organism", "Mouse"],
      ["technique", "Mass spectrometry"],
    ],
    figures: [
      {
        key: "f1",
        image: "bar",
        label: "Fig 2C",
        caption: "LC3-II flux across feeding cycles",
        type: "bar chart",
        page: 5,
        cover: true,
      },
    ],
    notes: () =>
      templateDoc([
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
      ]),
    addedDaysAgo: 6,
    noPdf: true,
    modifiedMinutesAgo: 6 * DAY,
  },
  {
    title: "Mitochondrial calcium uniporter loss protects cardiomyocytes after ischemic injury",
    authors: [
      ["Priya", "Nair"],
      ["Daniel", "Ortega"],
      ["Mei", "Takahashi"],
      ["Sven", "Holm"],
      ["Alicia", "Grant"],
      ["Ben", "Okoro"],
    ],
    journal: "Circ. Res.",
    volume: "134",
    issue: "7",
    pages: "812–829",
    published: "2025-11-28",
    doi: "10.1161/res.125.04121",
    pmid: "41022873",
    sourceUrl: "https://www.ahajournals.org/doi/10.1161/RES.125.04121",
    status: "draft",
    tags: [
      ["topic", "Cardiac injury"],
      ["gene", "MCU"],
      ["organism", "Mouse"],
    ],
    figures: [
      {
        key: "f1",
        image: "histology",
        label: "Fig 1D",
        caption: "Infarct area, H&E",
        type: "histology",
        page: 3,
        cover: true,
      },
    ],
    notes: null,
    addedDaysAgo: 0.1,
    noPdf: true,
    modifiedMinutesAgo: 140,
  },
];

/** ¹³C, as text. Kept as a helper so the notes read naturally above. */
function sup13c() {
  return "¹³C";
}

async function deleteDemoUser() {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const demoEmails = [DEMO_EMAIL, ...LEGACY_DEMO_EMAILS];
  for (const existing of data.users.filter((u) => u.email && demoEmails.includes(u.email))) {
    await deleteUserAndFiles(existing.id);
  }
}

async function deleteUserAndFiles(userId: string) {
  // Storage objects aren't removed by the auth cascade; delete the user's folders first.
  for (const bucket of ["figures", "pdfs"]) {
    const folders = await admin.storage.from(bucket).list(userId, { limit: 1000 });
    for (const folder of folders.data ?? []) {
      const files = await admin.storage.from(bucket).list(`${userId}/${folder.name}`, { limit: 1000 });
      const paths = (files.data ?? []).map((f) => `${userId}/${folder.name}/${f.name}`);
      if (paths.length) await admin.storage.from(bucket).remove(paths);
    }
  }
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw error;
}

/**
 * Generate the paper's demo PDF, store it and its page text, and point the paper at it. Done with
 * the admin client directly: attach_pdf checks auth.uid(), which the service role doesn't have.
 */
async function seedPdf(seed: SeedPaper, ownerId: string, paperId: string, addedAt: string) {
  const input = {
    title: seed.title,
    authors: seed.authors,
    journal: seed.journal,
    volume: seed.volume,
    issue: seed.issue,
    pages: seed.pages,
    published: seed.published,
    doi: seed.doi,
    tags: seed.tags,
    figures: seed.figures.map((f) => ({ ...f, imagePath: join(COVERS, `${f.image}.png`) })),
    highlights: seed.highlights ?? [],
    pageCount: seed.pdfPages,
  };
  const bytes = await renderSeedPdf(input);
  const extracted = await extractPdf(bytes);
  const problems = checkSeedPdf(input, extracted);
  if (problems.length) throw new Error(`demo PDF for "${seed.title}":\n  ${problems.join("\n  ")}`);

  const path = `${ownerId}/${paperId}/${crypto.randomUUID()}.pdf`;
  const upload = await admin.storage.from("pdfs").upload(path, bytes, { contentType: "application/pdf" });
  if (upload.error) throw new Error(`upload PDF: ${upload.error.message}`);
  must(
    await admin.from("paper_pages").insert(
      extracted.pages.map((pg) => ({
        paper_id: paperId,
        owner_id: ownerId,
        page: pg.page,
        text: pg.text,
        headings: pg.headings,
      })),
    ),
    "insert PDF page text",
  );
  const family = seed.authors[0]?.[1] ?? "paper";
  must(
    await admin
      .from("papers")
      .update({
        pdf_path: path,
        pdf_filename: `${family}_${seed.published.slice(0, 4)}_${seed.journal}.pdf`.replace(/[^\p{L}\p{N}._-]+/gu, "_"),
        pdf_size_bytes: bytes.byteLength,
        pdf_page_count: extracted.pageCount,
        pdf_added_at: addedAt,
        pdf_source: "upload",
        pdf_text_status: extracted.textStatus,
      })
      .eq("id", paperId),
    "attach PDF",
  );
}

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

/** Throw on a Supabase error; otherwise return the data (non-null when a select was requested). */
function must<R extends { data: unknown; error: { message: string } | null }>(
  result: R,
  what: string,
): NonNullable<R["data"]> {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data as NonNullable<R["data"]>;
}

async function main() {
  console.log("Seeding demo account…");
  await deleteDemoUser();

  const { data: created, error } = await admin.auth.admin.createUser({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: DEMO_NAME },
  });
  if (error || !created.user) throw error ?? new Error("createUser returned no user");
  const ownerId = created.user.id;

  // Tag types: the sign-up trigger already created "Topic"; add the rest in order.
  const topic = must(
    await admin.from("tag_types").select("id").eq("owner_id", ownerId).eq("name", TAG_TYPES.topic.name).single(),
    "find Topic tag type",
  );
  const extraTypes = must(
    await admin
      .from("tag_types")
      .insert(
        (Object.keys(TAG_TYPES) as TagType[])
          .filter((key) => key !== "topic")
          .map((key, i) => ({ owner_id: ownerId, ...TAG_TYPES[key], position: i + 1 })),
      )
      .select("id, name"),
    "insert tag types",
  );
  const typeId = new Map<TagType, string>([["topic", topic.id]]);
  for (const key of Object.keys(TAG_TYPES) as TagType[]) {
    const row = extraTypes.find((t) => t.name === TAG_TYPES[key].name);
    if (row) typeId.set(key, row.id);
  }

  // Tags (shared across papers).
  const tagKey = (type: TagType, name: string) => `${type}:${name.toLowerCase()}`;
  const tagRows = new Map<string, { name: string; type: TagType }>();
  for (const paper of PAPERS) for (const [type, name] of paper.tags) tagRows.set(tagKey(type, name), { name, type });
  const tagList = [...tagRows.values()];
  const tags = must(
    await admin
      .from("tags")
      .insert(tagList.map((t) => ({ name: t.name, type_id: typeId.get(t.type)!, owner_id: ownerId })))
      .select("id, name, type_id"),
    "insert tags",
  );
  const typeKeyById = new Map([...typeId].map(([key, id]) => [id, key]));
  const tagId = new Map(tags.map((t) => [tagKey(typeKeyById.get(t.type_id)!, t.name), t.id]));

  // Figure types: new accounts get the starter list (handle_new_user); add the demo's extras.
  const figureTypeRows = must(
    await admin.from("figure_types").select("id, name, position").eq("owner_id", ownerId),
    "load figure types",
  );
  const figureTypeId = new Map(figureTypeRows.map((t) => [t.name.toLowerCase(), t.id]));
  const seedTypeNames = new Map(PAPERS.flatMap((p) => p.figures.map((f) => [f.type.toLowerCase(), f.type] as const)));
  const extraFigureTypes = [...seedTypeNames.values()].filter((name) => !figureTypeId.has(name.toLowerCase()));
  if (extraFigureTypes.length) {
    const inserted = must(
      await admin
        .from("figure_types")
        .insert(
          extraFigureTypes.map((name, i) => ({
            owner_id: ownerId,
            name: name.charAt(0).toUpperCase() + name.slice(1),
            position: figureTypeRows.length + i,
          })),
        )
        .select("id, name"),
      "insert figure types",
    );
    for (const t of inserted) figureTypeId.set(t.name.toLowerCase(), t.id);
  }

  for (const seed of PAPERS) {
    const paperId = crypto.randomUUID();
    const createdAt = ago(seed.addedDaysAgo * DAY);

    must(
      await admin.from("papers").insert({
        id: paperId,
        owner_id: ownerId,
        title: seed.title,
        authors: seed.authors.map(([given, family]) => ({ given, family })),
        journal: seed.journal,
        volume: seed.volume ?? null,
        issue: seed.issue ?? null,
        pages: seed.pages ?? null,
        published_on: seed.published,
        published_precision: "day",
        doi: seed.doi.toLowerCase(),
        pmid: seed.pmid ?? null,
        source_url: seed.sourceUrl,
        status: seed.status,
        starred: seed.starred ?? false,
        recommended: seed.recommended ?? false,
        my_research: seed.myResearch ?? false,
        created_at: createdAt,
      }),
      `insert paper "${seed.title}"`,
    );

    // Figures (each gets its own copy of the image file).
    const figureIds: Record<string, string> = {};
    let coverId: string | null = null;
    for (const f of seed.figures) {
      const figureId = crypto.randomUUID();
      const path = `${ownerId}/${paperId}/${figureId}.png`;
      const bytes = readFileSync(join(COVERS, `${f.image}.png`));
      const upload = await admin.storage.from("figures").upload(path, bytes, { contentType: "image/png" });
      if (upload.error) throw new Error(`upload ${f.image}: ${upload.error.message}`);
      must(
        await admin.from("figures").insert({
          id: figureId,
          owner_id: ownerId,
          paper_id: paperId,
          image_path: path,
          width: 640,
          height: 400,
          label: f.label,
          title: f.caption,
          caption: f.legend ?? "",
          interpretation: f.interpretation ?? "",
          figure_type_id: figureTypeId.get(f.type.toLowerCase()) ?? null,
          source: f.source ?? "main",
          source_page: f.page ?? null,
        }),
        `insert figure ${f.label}`,
      );
      figureIds[f.key] = figureId;
      if (f.cover) coverId = figureId;
    }
    if (coverId) must(await admin.from("papers").update({ cover_figure_id: coverId }).eq("id", paperId), "set cover");

    must(
      await admin.from("paper_tags").insert(
        seed.tags.map(([type, name]) => ({
          paper_id: paperId,
          tag_id: tagId.get(tagKey(type, name))!,
          owner_id: ownerId,
        })),
      ),
      "link tags",
    );

    if (seed.highlights?.length) {
      must(
        await admin.from("highlights").insert(
          seed.highlights.map((h) => ({
            owner_id: ownerId,
            paper_id: paperId,
            page: h.page,
            quote: h.quote,
            section_label: h.section,
            rects: [],
          })),
        ),
        "insert highlights",
      );
    }

    if (!seed.noPdf) await seedPdf(seed, ownerId, paperId, createdAt);

    if (seed.notes) {
      const notesDoc = seed.notes(figureIds);
      const derived = deriveNotes(notesDoc);
      const editedAt = ago(seed.modifiedMinutesAgo);
      const note = must(
        await admin
          .from("notes")
          .insert({
            owner_id: ownerId,
            paper_id: paperId,
            doc: notesDoc,
            plain_text: derived.plainText,
            word_count: derived.wordCount,
            sections_filled: derived.sections,
            last_edited_at: editedAt,
            created_at: createdAt,
          })
          .select("id")
          .single(),
        "insert notes",
      );
      must(
        await admin.from("note_versions").insert({
          owner_id: ownerId,
          note_id: note.id,
          doc: notesDoc,
          reason: "legacy",
          word_count: derived.wordCount,
          created_at: editedAt,
        }),
        "insert note version",
      );

      for (const f of derived.findings) {
        const row = must(
          await admin
            .from("findings")
            .insert({
              owner_id: ownerId,
              paper_id: paperId,
              label: f.label,
              summary: f.summary,
              position: f.position,
              node_id: f.nodeId,
            })
            .select("id")
            .single(),
          `insert finding ${f.label}`,
        );
        if (f.figureIds.length) {
          must(
            await admin.from("figures").update({ finding_id: row.id }).in("id", f.figureIds),
            "link figures to finding",
          );
        }
      }
    }

    // Last: child inserts above bump modified_at to now, so set the intended value at the end.
    must(
      await admin
        .from("papers")
        .update({ modified_at: ago(seed.modifiedMinutesAgo) })
        .eq("id", paperId),
      "set modified_at",
    );
    console.log(`  ✓ ${seed.title.slice(0, 70)}`);
  }

  console.log(`\nDone. Sign in at http://localhost:3000/login as\n  ${DEMO_EMAIL}\n  ${DEMO_PASSWORD}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
