import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { hasContent } from "./derive";
import type { BlockNode } from "./schema";

/**
 * Sections of a live editor document (ProseMirror nodes). A section is a level-2 heading plus
 * every block up to the next level-2 heading; blocks before the first H2 belong to no section.
 * `filled` follows the same rules as `deriveNotes` (auto sections always count as filled).
 */
export type EditorSection = {
  id: string;
  title: string;
  auto: string | null;
  /** Position of the heading. */
  pos: number;
  /** Position just after the section's last block. */
  end: number;
  filled: boolean;
};

const isSection = (node: PMNode) => node.type.name === "heading" && node.attrs.level === 2;

export function listSections(doc: PMNode): EditorSection[] {
  const sections: EditorSection[] = [];
  let current: EditorSection | null = null;

  doc.forEach((node, offset) => {
    if (isSection(node)) {
      if (current) current.end = offset;
      current = {
        id: node.attrs.id,
        title: node.textContent.trim() || "Untitled section",
        auto: node.attrs.auto ?? null,
        pos: offset,
        end: doc.content.size,
        filled: Boolean(node.attrs.auto),
      };
      sections.push(current);
    } else if (current && !current.filled && hasContent(node.toJSON() as BlockNode)) {
      current.filled = true;
    }
  });

  return sections;
}

/**
 * Move the section `sectionId` (heading and all its blocks) so it sits right before the section
 * `beforeSectionId`, or at the end of the document when that is null. Content before the first
 * section stays put. Returns `tr` with the steps added (unchanged when the move is a no-op).
 */
export function moveSection(tr: Transaction, sectionId: string, beforeSectionId: string | null): Transaction {
  const sections = listSections(tr.doc);
  const section = sections.find((s) => s.id === sectionId);
  if (!section) return tr;

  let target: number;
  if (beforeSectionId === null) {
    target = tr.doc.content.size;
  } else {
    const before = sections.find((s) => s.id === beforeSectionId);
    if (!before) return tr;
    target = before.pos;
  }
  if (target >= section.pos && target <= section.end) return tr;

  const content = tr.doc.slice(section.pos, section.end).content;
  if (target > section.end) {
    tr.insert(target, content);
    tr.delete(section.pos, section.end);
  } else {
    tr.delete(section.pos, section.end);
    tr.insert(target, content);
  }
  return tr;
}
