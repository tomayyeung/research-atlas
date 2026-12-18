/**
 * The notes documents scripts/seed.ts creates. The script runs against the database on import,
 * so instead of importing it, this evaluates just its PAPERS table with the real builders.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as builders from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";

type SeedPaper = { title: string; notes: ((fig: Record<string, string>) => NotesDoc) | null };

function loadSeedPapers(): SeedPaper[] {
  const source = readFileSync("scripts/seed.ts", "utf8");
  const start = source.indexOf("const PAPERS");
  const end = source.indexOf("async function deleteDemoUser");
  if (start < 0 || end < start) throw new Error("scripts/seed.ts changed shape: PAPERS not found");
  const js = ts.transpileModule(`${source.slice(start, end)}\nreturn PAPERS;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const names = Object.keys(builders);
  const values = names.map((name) => builders[name as keyof typeof builders]);
  // The DAY constant sits just above PAPERS; the table only uses it for dates.
  return new Function("DAY", ...names, js)(24 * 60, ...values) as SeedPaper[];
}

// Seed notes take a map of figure keys to figure row ids; any key resolves to a fresh uuid.
const figureIds = new Proxy({} as Record<string, string>, { get: () => crypto.randomUUID() });

/** Every seeded paper that has notes, with its document. */
export function seedDocs(): { title: string; doc: NotesDoc }[] {
  return loadSeedPapers()
    .filter((paper) => paper.notes)
    .map((paper) => ({ title: paper.title, doc: paper.notes!(figureIds) }));
}
