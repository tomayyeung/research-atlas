/**
 * Node identity for parsed Markdown. Heading and footnote ids are not written in the Markdown (they
 * would clutter it), so they are carried over from the document the Markdown was made from:
 * headings by level + text + order, footnotes by text + page + order. Items whose text changed are
 * paired with the unmatched item at the same place, so editing a heading keeps its id. Items still
 * unmatched are then looked up by exact text anywhere in `previous` (a moved section), and in
 * `fallback` (the document the Markdown view opened with), so a transient parse — a half-typed
 * fence that swallowed the rest of the notes for a moment — can't make them lose their identity.
 *
 * A heading's `auto` marker (a section filled in from the entry header) is only carried over when
 * the heading still has that section's title: never by position alone, so a heading the user wrote
 * can't silently become a hidden, generated section.
 *
 * Findings and figures write their ids explicitly. Ones without an id (typed by hand) take the id
 * of the matching finding / figure in `previous` (by title + summary, or figure + caption, and
 * order), so they keep a stable id across parses; repeated ids stay with the node that matches the
 * previous owner, and the others get fresh ids.
 */
import { autoSectionFor, newId } from "../builders";
import { eachBlock, inlineText } from "../derive";
import type { BlockNode, FigureNode, FindingNode, FootnoteNode, HeadingNode, InlineNode, NotesDoc } from "../schema";

export { eachBlock } from "../derive";

function inlineContent(node: BlockNode): InlineNode[] {
  switch (node.type) {
    case "heading":
    case "paragraph":
    case "paperQuote":
    case "finding":
      return node.content ?? [];
    default:
      return [];
  }
}

function collect(doc: NotesDoc) {
  const headings: HeadingNode[] = [];
  const footnotes: FootnoteNode[] = [];
  const findings: FindingNode[] = [];
  const figures: FigureNode[] = [];
  eachBlock(doc.content, (node) => {
    if (node.type === "heading") headings.push(node);
    if (node.type === "finding") findings.push(node);
    if (node.type === "figure") figures.push(node);
    for (const inline of inlineContent(node)) if (inline.type === "footnote") footnotes.push(inline);
  });
  return { headings, footnotes, findings, figures };
}

const MAX_LCS_CELLS = 250_000;

/** Index pairs of equal keys, in order: common prefix and suffix, then an LCS of the middle. */
function matchKeys(a: string[], b: string[]): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const pairs: [number, number][] = [];
  for (let k = 0; k < start; k++) pairs.push([k, k]);

  const n = endA - start;
  const m = endB - start;
  if (n * m <= MAX_LCS_CELLS) {
    // lengths[i][j] = LCS of a[start + i..endA) and b[start + j..endB)
    const lengths = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lengths[i]![j] =
          a[start + i] === b[start + j]
            ? lengths[i + 1]![j + 1]! + 1
            : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
      }
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[start + i] === b[start + j]) pairs.push([start + i++, start + j++]);
      else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++;
      else j++;
    }
  } else {
    // Too large to align exactly: match greedily in order.
    for (let i = start, j = start; j < endB; j++) {
      const k = a.indexOf(b[j]!, i);
      if (k !== -1 && k < endA) {
        pairs.push([k, j]);
        i = k + 1;
      }
    }
  }
  for (let k = 0; k < a.length - endA; k++) pairs.push([endA + k, endB + k]);
  return pairs;
}

/**
 * For each item of `next`, the index of its counterpart in `previous` (or null). Exact key matches
 * come first (in order); unmatched items between two matches then pair up in order.
 */
export function align<T>(
  previous: T[],
  next: T[],
  key: (item: T) => string,
  compatible: (a: T, b: T) => boolean,
): (number | null)[] {
  const result: (number | null)[] = next.map(() => null);
  const pairs = matchKeys(previous.map(key), next.map(key));
  for (const [i, j] of pairs) result[j] = i;

  const bounds: [number, number][] = [[-1, -1], ...pairs, [previous.length, next.length]];
  for (let g = 0; g + 1 < bounds.length; g++) {
    let i = bounds[g]![0] + 1;
    const [prevEnd, nextEnd] = bounds[g + 1]!;
    for (let j = bounds[g]![1] + 1; j < nextEnd; j++) {
      let k = i;
      while (k < prevEnd && !compatible(previous[k]!, next[j]!)) k++;
      if (k < prevEnd) {
        result[j] = k;
        i = k + 1;
      }
    }
  }
  return result;
}

const titleOf = (h: HeadingNode) => inlineText(h.content).replace(/\s+/g, " ").trim().toLowerCase();

/** Whether `heading` may keep `source`'s auto marker: it still has that section's title. */
function keepsAuto(source: HeadingNode, heading: HeadingNode): boolean {
  const auto = source.attrs.auto;
  if (!auto) return false;
  const title = titleOf(heading);
  return title === titleOf(source) || autoSectionFor(title) === auto;
}

/**
 * Second chance for items `align` left unmatched: an exact key match among unused items of each
 * source in turn (anywhere, so moved items are found). Returns the source item per next item.
 */
function rematch<T>(
  next: T[],
  matched: (T | null)[],
  sources: T[][],
  key: (item: T) => string,
  idOf: (item: T) => string,
  used: Set<string>,
) {
  for (const source of sources) {
    const byKey = new Map<string, T[]>();
    for (const item of source) {
      if (used.has(idOf(item))) continue;
      const list = byKey.get(key(item));
      if (list) list.push(item);
      else byKey.set(key(item), [item]);
    }
    next.forEach((item, j) => {
      if (matched[j] !== null) return;
      const candidates = byKey.get(key(item));
      while (candidates?.length) {
        const candidate = candidates.shift()!;
        if (used.has(idOf(candidate))) continue;
        matched[j] = candidate;
        used.add(idOf(candidate));
        break;
      }
    });
  }
}

/** Assigns ids in place; returns warnings for ids that had to be replaced. */
export function assignIdentity(doc: NotesDoc, previous: NotesDoc | undefined, fallback?: NotesDoc): string[] {
  const warnings: string[] = [];
  const next = collect(doc);
  const empty = { headings: [], footnotes: [], findings: [], figures: [] };
  const prev = previous ? collect(previous) : empty;
  const back = fallback && fallback !== previous ? collect(fallback) : empty;

  // Headings
  const headingKey = (h: HeadingNode) => `${h.attrs.level}\u0000${inlineText(h.content)}`;
  const usedHeadings = new Set<string>();
  const headingSources: (HeadingNode | null)[] = align(
    prev.headings,
    next.headings,
    headingKey,
    (a, b) => a.attrs.level === b.attrs.level,
  ).map((match) => {
    const source = match === null ? null : prev.headings[match]!;
    if (source) usedHeadings.add(source.attrs.id);
    return source;
  });
  rematch(next.headings, headingSources, [prev.headings, back.headings], headingKey, (h) => h.attrs.id, usedHeadings);
  next.headings.forEach((heading, j) => {
    const source = headingSources[j];
    heading.attrs.id = source?.attrs.id || newId(heading.attrs.level === 2 ? "sec" : "h");
    heading.attrs.auto = source && keepsAuto(source, heading) ? source.attrs.auto : null;
  });

  // Footnotes
  const footnoteKey = (f: FootnoteNode) => `${f.attrs.text}\u0000${f.attrs.page ?? ""}`;
  const usedFootnotes = new Set<string>();
  const footnoteSources: (FootnoteNode | null)[] = align(prev.footnotes, next.footnotes, footnoteKey, () => true).map(
    (match) => {
      const source = match === null ? null : prev.footnotes[match]!;
      if (source) usedFootnotes.add(source.attrs.id);
      return source;
    },
  );
  rematch(
    next.footnotes,
    footnoteSources,
    [prev.footnotes, back.footnotes],
    footnoteKey,
    (f) => f.attrs.id,
    usedFootnotes,
  );
  next.footnotes.forEach((footnote, j) => {
    footnote.attrs.id = footnoteSources[j]?.attrs.id || newId("fn");
  });

  // Findings and figures
  const findingKey = (f: FindingNode) => `${f.attrs.title}\u0000${inlineText(f.content)}`;
  carryIds(
    next.findings,
    prev.findings,
    findingKey,
    (a, b) => a.attrs.title === b.attrs.title || findingKey(a) === findingKey(b),
    "fnd",
    "finding",
    warnings,
  );
  const figureKey = (f: FigureNode) => `${f.attrs.figureId ?? ""}\u0000${f.attrs.caption}`;
  carryIds(
    next.figures,
    prev.figures,
    figureKey,
    (a, b) => a.attrs.figureId === b.attrs.figureId,
    "fig",
    "figure",
    warnings,
  );
  return warnings;
}

/**
 * Ids for findings / figures: explicit ids are kept (a repeated id stays with the node matching its
 * previous owner, else the first), id-less nodes take the id of the matching previous node whose
 * id isn't used explicitly, and anything left gets a fresh id.
 */
function carryIds<T extends FindingNode | FigureNode>(
  nodes: T[],
  previous: T[],
  key: (node: T) => string,
  compatible: (a: T, b: T) => boolean,
  prefix: string,
  what: string,
  warnings: string[],
) {
  const previousOwner = new Map(previous.map((node) => [node.attrs.id, node]));
  const keeper = new Map<string, T>();
  for (const node of nodes) {
    const id = node.attrs.id;
    if (!id) continue;
    const current = keeper.get(id);
    if (!current) keeper.set(id, node);
    else {
      const owner = previousOwner.get(id);
      if (owner && key(owner) === key(node) && key(owner) !== key(current)) keeper.set(id, node);
    }
  }
  const explicit = new Set(keeper.keys());
  for (const node of nodes) {
    const id = node.attrs.id;
    if (id && keeper.get(id) !== node) {
      warnings.push(`Two ${what}s had the id "${id}"; one got a new id.`);
      node.attrs.id = "";
    }
  }

  const idless = nodes.filter((node) => !node.attrs.id);
  const candidates = previous.filter((node) => !explicit.has(node.attrs.id));
  const used = new Set(explicit);
  align(candidates, idless, key, compatible).forEach((match, j) => {
    const source = match === null ? null : candidates[match]!;
    if (source && !used.has(source.attrs.id)) {
      idless[j]!.attrs.id = source.attrs.id;
      used.add(source.attrs.id);
    }
  });
  for (const node of idless) {
    if (!node.attrs.id) {
      let id = newId(prefix);
      while (used.has(id)) id = newId(prefix);
      node.attrs.id = id;
      used.add(id);
    }
  }
}
