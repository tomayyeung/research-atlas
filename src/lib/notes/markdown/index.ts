/**
 * The notes Markdown dialect: lossless conversion between NotesDoc and Markdown (docs/markdown.md).
 *
 * Guarantees (tests/unit/markdown*.test.ts):
 * - `markdownToDoc(docToMarkdown(d), { previous: d }).doc` deep-equals `normalizeDoc(d)`;
 * - `docToMarkdown(markdownToDoc(m).doc)` is a fixed point after one pass;
 * - parsing never throws and never drops text: anything unsupported is kept as text + a warning.
 *
 * Pure TypeScript with no DOM: runs in the browser, in server routes and in tests.
 */
import { normalizeDoc } from "../normalize";
import type { BlockNode, NotesDoc } from "../schema";
import { Converter } from "./from-markdown";
import { assignIdentity } from "./identity";
import { parseMarkdownTree } from "./parser";

export { docToMarkdown } from "./to-markdown";

export type MarkdownParseResult = {
  doc: NotesDoc;
  warnings: string[];
  /**
   * Set when the Markdown ends inside a block that was never closed (a ``` code fence or a :::
   * directive running to the end of the text). Such a parse swallows everything after the opening
   * line, so it is an edit in progress: callers shouldn't save it or use it as `previous`. The
   * value says what to do, for the user.
   */
  incomplete?: string;
};

export type MarkdownParseOptions = {
  /**
   * The document the Markdown was produced from. Heading ids (and their `auto` markers) and
   * footnote ids aren't written in the Markdown; they are restored from here by matching text.
   */
  previous?: NotesDoc;
  /**
   * A second identity source, consulted for headings and footnotes `previous` doesn't match (e.g.
   * the document a Markdown editing session started from, while `previous` is the last parse).
   */
  fallback?: NotesDoc;
};

/**
 * YAML front matter (`---`, then `key: …` lines, then `---` / `...`) at the very start, as Markdown
 * exports write it. The key line right after the opening `---` tells it apart from a horizontal rule
 * (the writer always puts a blank line after one).
 */
const FRONT_MATTER = /^---[ \t]*\r?\n(?=[A-Za-z_][\w-]*:)[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
/** A level-1 title line (`# Title`) as the first content: exports write the paper title there. */
const TITLE_LINE = /^(?:[ \t]*\r?\n)*[ ]{0,3}#[ \t]+[^\n]*(?:\n|$)/;

/**
 * What of the Markdown is notes: an export's front matter and title line are not part of them.
 * (The notes have no level-1 headings, so a leading `# …` is a document title.)
 */
function notesBody(markdown: string): string {
  const body = markdown.replace(FRONT_MATTER, "");
  return body.replace(TITLE_LINE, "");
}

export function markdownToDoc(markdown: string, options: MarkdownParseOptions = {}): MarkdownParseResult {
  const source = notesBody(markdown);
  const converter = new Converter(source);
  let content: BlockNode[];
  try {
    content = converter.convertRoot(parseMarkdownTree(source).children);
  } catch (error) {
    // Defensive: the parser is total, but if it ever fails the text must still survive.
    converter.warn(`The Markdown couldn't be fully read (${error instanceof Error ? error.message : String(error)}).`);
    content = source.split(/\n{2,}/).map((chunk) => ({ type: "paragraph", content: [{ type: "text", text: chunk }] }));
  }
  const doc = normalizeDoc({ type: "doc", content });
  const warnings = [...converter.warnings, ...assignIdentity(doc, options.previous, options.fallback)];
  return converter.incomplete ? { doc, warnings, incomplete: converter.incomplete } : { doc, warnings };
}
