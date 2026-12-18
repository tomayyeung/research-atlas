import type { NotesDoc } from "@/lib/notes/schema";

/**
 * Unsaved-changes safety net: the editor keeps its latest unsaved document in localStorage (one
 * entry per paper) until a save of that content succeeds. If the tab closes, the browser crashes,
 * the session ends or saving keeps failing, the next editor session on this device offers it back.
 */

export type LocalDraft = {
  doc: NotesDoc;
  /** The server revision the unsaved edits were made on. */
  baseRevision: number;
  /** ISO time of the last local change. */
  updatedAt: string;
};

const PREFIX = "research-atlas:notes-draft:";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDraft(paperId: string): LocalDraft | null {
  try {
    const raw = storage()?.getItem(PREFIX + paperId);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LocalDraft>;
    const doc = value.doc as { type?: unknown; content?: unknown } | undefined;
    if (
      !doc ||
      doc.type !== "doc" ||
      !Array.isArray(doc.content) ||
      typeof value.baseRevision !== "number" ||
      typeof value.updatedAt !== "string"
    ) {
      return null;
    }
    return { doc: value.doc as NotesDoc, baseRevision: value.baseRevision, updatedAt: value.updatedAt };
  } catch {
    return null;
  }
}

/** Store the draft; false if the browser refused (storage full or disabled). */
export function writeDraft(paperId: string, draft: LocalDraft): boolean {
  try {
    const store = storage();
    if (!store) return false;
    store.setItem(PREFIX + paperId, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(paperId: string) {
  try {
    storage()?.removeItem(PREFIX + paperId);
  } catch {
    // Storage unavailable: nothing to clear.
  }
}
