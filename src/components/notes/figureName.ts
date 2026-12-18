/** Longest caption excerpt used as a figure's name. */
const EXCERPT = 28;

/**
 * How to refer to a figure in chips, buttons and lists: its label ("Fig 2B"), else the start of
 * its caption, else "Figure N" (N = its position, 1-based) — never a bare "Figure" that can't tell
 * two figures apart.
 */
export function figureName(label: string | null | undefined, caption: string | null | undefined, n: number): string {
  const name = label?.trim();
  if (name) return name;
  const text = caption?.replace(/\s+/g, " ").trim();
  if (text) return text.length > EXCERPT ? `${text.slice(0, EXCERPT - 1).trimEnd()}…` : text;
  return `Figure ${n}`;
}

type FigureLike = { type: string; attrs?: Record<string, unknown>; content?: unknown };

/** The caption each figure (by figures-table id) has where it first appears in a document. */
export function docFigureCaptions(blocks: readonly FigureLike[] | undefined): Map<string, string> {
  const captions = new Map<string, string>();
  const walk = (nodes: readonly FigureLike[] | undefined) => {
    for (const node of nodes ?? []) {
      if (node.type === "figure") {
        const id = node.attrs?.figureId;
        const caption = node.attrs?.caption;
        if (typeof id === "string" && !captions.has(id) && typeof caption === "string" && caption.trim()) {
          captions.set(id, caption);
        }
      } else if (Array.isArray(node.content)) {
        walk(node.content as FigureLike[]);
      }
    }
  };
  walk(blocks);
  return captions;
}
