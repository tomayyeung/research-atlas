import "server-only";

import { deriveNotes } from "@/lib/notes/derive";
import type { NotesDoc } from "@/lib/notes/schema";
import type { ServerSupabase } from "@/lib/supabase/server";

/**
 * Store a notes doc through the save_note SQL function: it checks the revision the caller loaded
 * (so two tabs can't silently overwrite each other), stores the doc with its derived fields,
 * syncs findings and figure links, and applies the version-history snapshot policy in one
 * transaction. Used by the editor's actions and by the Figures page (linking a figure to a
 * finding rewrites the doc). Runs with the user's own session, so RLS applies throughout.
 */

export type SaveNotesResult =
  | { ok: true; revision: number; savedAt: string; snapshotTaken: boolean }
  | {
      ok: false;
      error: string;
      conflict?: true;
      currentRevision?: number;
      /** The doc fails validation; `error` says why ("Can't save: a footnote is longer than …"). Retrying won't help. */
      invalid?: true;
      /** The session ended (signed out elsewhere). */
      signedOut?: true;
    };

export const CONFLICT_ERROR = "These notes were changed in another tab or device.";

export type PersistOptions = {
  paperId: string;
  doc: NotesDoc;
  expectedRevision: number;
  snapshot?: "auto" | "done" | "leave" | "restore";
  snapshotPrevious?: "before_restore" | "discard" | "overwritten";
  /** With "discard": keep this doc (the editor's current one) instead of the stored one. */
  previousDoc?: NotesDoc;
};

export async function persistNote(supabase: ServerSupabase, options: PersistOptions): Promise<SaveNotesResult> {
  const derived = deriveNotes(options.doc);
  const { data, error } = await supabase.rpc("save_note", {
    p_paper_id: options.paperId,
    p_doc: options.doc,
    p_expected_revision: options.expectedRevision,
    p_plain_text: derived.plainText,
    p_word_count: derived.wordCount,
    p_sections_filled: derived.sections,
    p_findings: derived.findings.map((f) => ({
      node_id: f.nodeId,
      label: f.label,
      title: f.title,
      summary: f.summary,
      position: f.position,
      figure_ids: f.figureIds,
    })),
    p_snapshot: options.snapshot,
    p_snapshot_previous: options.snapshotPrevious,
    p_previous_doc: options.previousDoc,
    p_previous_word_count: options.previousDoc ? deriveNotes(options.previousDoc).wordCount : undefined,
  });
  if (error?.code === "RA409") {
    return { ok: false, error: CONFLICT_ERROR, conflict: true, currentRevision: Number(error.details) || 0 };
  }
  if (error?.code === "P0002") return { ok: false, error: "Paper not found." };
  if (error) throw new Error(`save_note: ${error.message}`);
  const row = data[0];
  if (!row) throw new Error("save_note returned no row");
  return {
    ok: true,
    revision: row.new_revision,
    savedAt: new Date(row.saved_at).toISOString(),
    snapshotTaken: row.snapshot_taken,
  };
}
