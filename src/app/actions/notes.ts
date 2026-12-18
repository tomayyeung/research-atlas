"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { storeFigureImage } from "@/lib/data/mutations";
import {
  getEditorFigures,
  readNoteVersion,
  readNoteVersions,
  toEditorFigures,
  type EditorFigureData,
  type NoteVersionReason,
  type NoteVersionSummary,
} from "@/lib/data/notes";
import { deriveNotes } from "@/lib/notes/derive";
import type { NotesDoc } from "@/lib/notes/schema";
import { checkNotesDoc, parseNotesDoc } from "@/lib/notes/validate";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { failure, SIGNED_OUT, uuid, type ActionResult } from "./shared";

/**
 * Notes editor persistence. Every save goes through the save_note SQL function, which checks the
 * revision the editor loaded (so two tabs can't silently overwrite each other), stores the doc
 * with its derived fields, syncs findings and applies the version-history snapshot policy in one
 * transaction. Runs with the user's own session, so RLS applies throughout.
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

export type SaveNotesInput = {
  paperId: string;
  doc: NotesDoc;
  expectedRevision: number;
  /**
   * "auto": autosave; "done": Done (always keeps a version); "leave": Back to entry (keeps a
   * version unless History already has this doc). Any save first keeps the doc it replaces when
   * that is due (see save_note).
   */
  snapshot: "auto" | "done" | "leave";
  /** "Keep mine" after a conflict: the server's doc being replaced is kept as an "overwritten" version. */
  overwrite?: boolean;
};

const CONFLICT_ERROR = "These notes were changed in another tab or device.";
const SIGNED_OUT_RESULT = { ...SIGNED_OUT, signedOut: true } as const;
const revision = z.number().int().min(0).max(2_147_483_647);

type PersistOptions = {
  paperId: string;
  doc: NotesDoc;
  expectedRevision: number;
  snapshot?: "auto" | "done" | "leave" | "restore";
  snapshotPrevious?: "before_restore" | "discard" | "overwritten";
  /** With "discard": keep this doc (the editor's current one) instead of the stored one. */
  previousDoc?: NotesDoc;
};

/** Validate a doc from the client; an invalid one becomes a non-retryable, human-readable result. */
function validDoc(value: unknown): { ok: true; doc: NotesDoc } | { ok: false; error: string; invalid: true } {
  const checked = checkNotesDoc(value);
  return checked.ok ? checked : { ok: false, error: `Can’t save: ${checked.reason}.`, invalid: true };
}

async function persist(supabase: ServerSupabase, options: PersistOptions): Promise<SaveNotesResult> {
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

const saveSchema = z.object({
  paperId: uuid,
  doc: z.unknown(),
  expectedRevision: revision,
  snapshot: z.enum(["auto", "done", "leave"]),
  overwrite: z.boolean().optional(),
});

/** Save the editor's document. Autosaves don't refresh the page; "done" and "leave" do, before navigating. */
export async function saveNotes(input: SaveNotesInput): Promise<SaveNotesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT_RESULT;
  try {
    const { paperId, doc, expectedRevision, snapshot, overwrite } = saveSchema.parse(input);
    const valid = validDoc(doc);
    if (!valid.ok) return valid;
    const supabase = await createClient();
    const result = await persist(supabase, {
      paperId,
      doc: valid.doc,
      expectedRevision,
      snapshot,
      snapshotPrevious: overwrite ? "overwritten" : undefined,
    });
    if (result.ok && snapshot !== "auto") refresh();
    return result;
  } catch (err) {
    return failure(err, "Couldn't save your notes. Try again.");
  }
}

export async function listNoteVersions(paperId: string): Promise<ActionResult<{ versions: NoteVersionSummary[] }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    return { ok: true, versions: await readNoteVersions(uuid.parse(paperId)) };
  } catch (err) {
    return failure(err, "Couldn't load the version history. Try again.");
  }
}

export async function getNoteVersion(
  versionId: string,
): Promise<ActionResult<{ doc: NotesDoc; createdAt: string; reason: NoteVersionReason }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const version = await readNoteVersion(uuid.parse(versionId));
    if (!version) return { ok: false, error: "That version no longer exists." };
    return { ok: true, doc: version.doc, createdAt: version.createdAt, reason: version.reason };
  } catch (err) {
    return failure(err, "Couldn't load this version. Try again.");
  }
}

const restoreSchema = z.object({ paperId: uuid, versionId: uuid, expectedRevision: revision });

/** Make an old version current. The doc it replaces is kept as a "before_restore" version. */
export async function restoreNoteVersion(input: {
  paperId: string;
  versionId: string;
  expectedRevision: number;
}): Promise<SaveNotesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT_RESULT;
  try {
    const { paperId, versionId, expectedRevision } = restoreSchema.parse(input);
    const version = await readNoteVersion(versionId);
    if (!version || version.paperId !== paperId) return { ok: false, error: "That version no longer exists." };

    let doc: NotesDoc;
    try {
      doc = parseNotesDoc(version.doc);
    } catch {
      return { ok: false, error: "This version can't be restored because its content is no longer valid." };
    }

    const supabase = await createClient();
    const result = await persist(supabase, {
      paperId,
      doc,
      expectedRevision,
      snapshot: "restore",
      snapshotPrevious: "before_restore",
    });
    if (result.ok) refresh();
    return result;
  } catch (err) {
    return failure(err, "Couldn't restore this version. Try again.");
  }
}

const discardSchema = z.object({
  paperId: uuid,
  doc: z.unknown(),
  current: z.unknown().optional(),
  expectedRevision: revision,
  notesExisted: z.boolean().optional(),
});

/**
 * Cancel an editing session: put back the doc as it was when the editor opened. The doc being
 * thrown away — `current`, the editor's document including edits not autosaved yet, or else the
 * stored one — is kept as a "discard" version first, so History can bring it back. If the session
 * never saved anything (no notes row yet), nothing is written.
 *
 * `notesExisted: false` (the paper had no notes when the editor opened): the notes row the session
 * created is deleted with its versions and findings, so the paper is back to "No notes yet".
 */
export async function discardSession(input: {
  paperId: string;
  doc: NotesDoc;
  current?: NotesDoc;
  expectedRevision: number;
  notesExisted?: boolean;
}): Promise<SaveNotesResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT_RESULT;
  try {
    const { paperId, doc, current, expectedRevision, notesExisted } = discardSchema.parse(input);
    const supabase = await createClient();

    if (notesExisted === false) {
      const { error } = await supabase.rpc("discard_new_note", {
        p_paper_id: paperId,
        p_expected_revision: expectedRevision,
      });
      if (error?.code === "RA409") {
        return { ok: false, error: CONFLICT_ERROR, conflict: true, currentRevision: Number(error.details) || 0 };
      }
      if (error?.code === "P0002") return { ok: false, error: "Paper not found." };
      if (error) throw new Error(`discard_new_note: ${error.message}`);
      refresh();
      return { ok: true, revision: 0, savedAt: new Date().toISOString(), snapshotTaken: false };
    }

    // The editor's doc is only kept if it is a valid document; otherwise the stored one is.
    const kept = current === undefined ? null : checkNotesDoc(current);
    const result = await persist(supabase, {
      paperId,
      doc: parseNotesDoc(doc),
      expectedRevision,
      snapshotPrevious: "discard",
      previousDoc: kept?.ok ? kept.doc : undefined,
    });
    if (result.ok) refresh();
    return result;
  } catch (err) {
    return failure(err, "Couldn't discard your changes. Try again.");
  }
}

/**
 * Upload an image from the editor. It's validated and stripped of metadata like a cover upload,
 * and becomes one of the paper's figures (so it also appears on the Figures page).
 * FormData: paperId, file.
 */
export async function uploadEditorFigure(formData: FormData): Promise<ActionResult<{ figure: EditorFigureData }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const paperId = uuid.parse(formData.get("paperId"));
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image file." };

    const supabase = await createClient();
    const { data: paper } = await supabase.from("papers").select("id").eq("id", paperId).maybeSingle();
    if (!paper) return { ok: false, error: "Paper not found." };

    const row = await storeFigureImage(supabase, user.id, paperId, file);
    const [figure] = await toEditorFigures(supabase, [row]);
    return { ok: true, figure: figure! };
  } catch (err) {
    return failure(err, "Couldn't upload the image. Try again.");
  }
}

/** The paper's figures with fresh signed URLs (the editor's Image picker refreshes with this). */
export async function listEditorFigures(paperId: string): Promise<ActionResult<{ figures: EditorFigureData[] }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    return { ok: true, figures: await getEditorFigures(uuid.parse(paperId)) };
  } catch (err) {
    return failure(err, "Couldn't load the figures. Try again.");
  }
}
