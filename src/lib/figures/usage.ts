import { eachBlock, inlineText } from "@/lib/notes/derive";
import { isSectionHeading, type BlockNode, type NotesDoc } from "@/lib/notes/schema";

/**
 * Where a figure appears in a paper's notes ("Used in notes" on the Figures page, brief §6.8):
 * as an image block, or listed on a Key findings entry. Each use knows the section it sits in,
 * so the link can open the notes there.
 */
export type FigureUse =
  | { kind: "image"; nodeId: string; sectionId: string | null; sectionTitle: string | null }
  | {
      kind: "finding";
      nodeId: string;
      sectionId: string | null;
      sectionTitle: string | null;
      /** "F2" */
      findingLabel: string;
      findingTitle: string;
    };

/** Every use of `figureId` in the doc, in document order (findings and images at any depth). */
export function figureUsage(doc: NotesDoc, figureId: string): FigureUse[] {
  const uses: FigureUse[] = [];
  let sectionId: string | null = null;
  let sectionTitle: string | null = null;

  const visit = (node: BlockNode) => {
    if (node.type === "figure" && node.attrs.figureId === figureId) {
      uses.push({ kind: "image", nodeId: node.attrs.id, sectionId, sectionTitle });
    } else if (node.type === "finding" && (node.attrs.figureIds ?? []).includes(figureId)) {
      uses.push({
        kind: "finding",
        nodeId: node.attrs.id,
        sectionId,
        sectionTitle,
        findingLabel: node.attrs.label,
        findingTitle: node.attrs.title,
      });
    }
  };

  for (const block of doc.content) {
    if (isSectionHeading(block)) {
      sectionId = block.attrs.id;
      sectionTitle = inlineText(block.content).trim() || "Untitled section";
      continue;
    }
    eachBlock([block], visit);
  }
  return uses;
}

/** "Key findings · F2" / "Figures & images" / "Notes" (before the first section). */
export function figureUseLabel(use: FigureUse): string {
  const section = use.sectionTitle ?? "Notes";
  return use.kind === "finding" ? `${section} · ${use.findingLabel}` : section;
}
