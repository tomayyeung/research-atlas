"use client";

import { useEffect, useState } from "react";
import { saveNotes } from "@/app/actions/notes";
import type { NotesDoc } from "@/lib/notes/schema";
import { checkNotesDoc } from "@/lib/notes/validate";
import { Autosaver, flushPendingEdits, NETWORK_ERROR, type AutosaveState, type SaveResponse } from "./chrome/autosaver";
import { clearDraft, readDraft, writeDraft, type LocalDraft } from "./chrome/localDraft";

const DRAFT_DELAY_MS = 250;
export const SIGNED_OUT_MESSAGE = "Your session has ended. Sign in again.";
const SERVER_ERROR = "The server had a problem saving your notes.";

/**
 * A save request threw instead of answering (no connection, server down, or the proxy sent the
 * request to the login page because the session ended). Work out which, so the message is right.
 */
async function explainFailure(): Promise<SaveResponse> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, error: "You’re offline.", unreachable: true };
  }
  try {
    // Signed in, /login redirects to the library; signed out, it shows the form.
    const response = await fetch("/login", { method: "HEAD", redirect: "manual", cache: "no-store" });
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      return { ok: false, error: SERVER_ERROR };
    }
    if (response.ok) return { ok: false, error: SIGNED_OUT_MESSAGE, signedOut: true };
    return { ok: false, error: SERVER_ERROR };
  } catch {
    return { ok: false, error: NETWORK_ERROR, unreachable: true };
  }
}

type SessionCallbacks = {
  getDoc: () => NotesDoc;
  peekDoc: () => NotesDoc;
  prepare: () => void;
  hasPendingInput: () => boolean;
};

/**
 * One editor session's saving: the Autosaver, the local draft and the page-lifecycle listeners.
 * Plain object (not hook state) so the callbacks can be swapped from an effect.
 */
class EditorSaveSession {
  readonly saver: Autosaver;
  /** A draft an earlier session left on this device, if it differs from the server's notes. */
  readonly recovered: LocalDraft | null = null;
  private callbacks: SessionCallbacks;
  /** While a recovered draft awaits the user's choice, it isn't overwritten or cleared. */
  private holdDraft = false;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly paperId: string,
    init: {
      revision: number;
      savedAt: string | null;
      keyOf: (doc: NotesDoc) => string;
      savedKey: string;
      callbacks: SessionCallbacks;
      onState: (state: AutosaveState) => void;
    },
  ) {
    this.callbacks = init.callbacks;
    this.saver = new Autosaver({
      revision: init.revision,
      savedAt: init.savedAt,
      getDoc: () => {
        flushPendingEdits();
        return this.callbacks.getDoc();
      },
      peekDoc: () => this.callbacks.peekDoc(),
      keyOf: init.keyOf,
      savedKey: init.savedKey,
      validate: (doc) => {
        const checked = checkNotesDoc(doc);
        return checked.ok ? null : `Can’t save: ${checked.reason}.`;
      },
      save: async ({ doc, expectedRevision, snapshot, overwrite }) => {
        try {
          return await saveNotes({ paperId, doc, expectedRevision, snapshot, overwrite });
        } catch {
          return explainFailure();
        }
      },
      onState: (next) => {
        init.onState(next);
        if (next.phase === "clean" && !this.holdDraft && !this.saver.hasUnsavedChanges()) {
          this.cancelDraftTimer();
          clearDraft(paperId);
        }
      },
      onLocalChange: () => {
        this.cancelDraftTimer();
        this.draftTimer = setTimeout(() => this.writeDraftNow(), DRAFT_DELAY_MS);
      },
    });

    // In the browser only (the server render has no storage, and shows no recovery bar either).
    const draft = readDraft(paperId);
    if (draft && init.keyOf(draft.doc) !== init.savedKey) {
      this.recovered = draft;
      this.holdDraft = true;
    } else if (draft) {
      clearDraft(paperId);
    }
  }

  setCallbacks(callbacks: SessionCallbacks) {
    this.callbacks = callbacks;
  }

  /** The user chose what to do with the recovered draft. */
  resolveRecovered(choice: "restore" | "discard") {
    this.holdDraft = false;
    if (choice === "discard") clearDraft(this.paperId);
  }

  /** Listen to the page lifecycle while the editor is on screen; returns the cleanup. */
  attach(): () => void {
    const { saver } = this;
    saver.wake();
    const onOnline = () => saver.online();
    const onFocus = () => saver.retryNow();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        this.commitPending();
        this.writeDraftNow();
        void saver.flush();
      } else {
        saver.retryNow();
      }
    };
    const onPageHide = () => {
      this.commitPending();
      this.writeDraftNow();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      this.commitPending();
      this.writeDraftNow();
      if (!saver.hasUnsavedChanges() && !this.callbacks.hasPendingInput()) return;
      void saver.flush();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      // Leaving the editor by client-side navigation (browser Back): keep a local copy, save what's
      // left as the session's end, and stop retrying from an editor that's no longer on screen.
      this.commitPending();
      this.writeDraftNow();
      if (saver.hasUnsavedChanges()) void saver.flush("leave");
      saver.suspend();
    };
  }

  private commitPending() {
    flushPendingEdits();
    this.callbacks.prepare();
  }

  private writeDraftNow() {
    this.cancelDraftTimer();
    if (this.holdDraft || !this.saver.hasUnsavedChanges()) return;
    writeDraft(this.paperId, {
      doc: this.callbacks.peekDoc(),
      baseRevision: this.saver.getState().revision,
      updatedAt: new Date().toISOString(),
    });
  }

  private cancelDraftTimer() {
    if (this.draftTimer) clearTimeout(this.draftTimer);
    this.draftTimer = null;
  }
}

/**
 * Autosave for the notes editor (see chrome/autosaver.ts for the policy), plus:
 * - a local draft of unsaved changes (chrome/localDraft.ts), written ~250 ms after each change and
 *   at once when the page is hidden or unloads, cleared when a save of that content succeeds; a
 *   draft left by an earlier session is returned as `recovered` for the editor to offer back;
 * - saving when the tab is hidden and when the editor unmounts (client-side navigation), then no
 *   more background retries from an editor that's gone;
 * - a warning before the page unloads with changes the server doesn't have yet (including typed
 *   input that isn't in the document yet);
 * - retrying a failed save when the connection comes back or the window gets focus.
 */
export function useAutosave({
  paperId,
  revision,
  savedAt,
  getDoc,
  peekDoc,
  keyOf,
  savedKey,
  prepare,
  hasPendingInput,
}: {
  paperId: string;
  revision: number;
  savedAt: string | null;
  /** The document to save: read when a save starts, so it is always the latest. */
  getDoc: () => NotesDoc;
  /** The document as it is now, without side effects. */
  peekDoc: () => NotesDoc;
  /** Canonical key of a document (same key = same notes). */
  keyOf: (doc: NotesDoc) => string;
  /** Key of the document the server has (the one the editor opened with). */
  savedKey: string;
  /** Commit edits still held outside the document (pending Markdown text, popovers). */
  prepare: () => void;
  /** Typed input that isn't part of the document yet (e.g. an unfinished Markdown block). */
  hasPendingInput: () => boolean;
}): {
  saver: Autosaver;
  state: AutosaveState;
  /** Unsaved changes an earlier session left on this device (differ from the server's notes). */
  recovered: LocalDraft | null;
  /** The user chose: "restore" (the caller loads it and saves) or "discard" (the draft is deleted). */
  resolveRecovered: (choice: "restore" | "discard") => void;
} {
  const [state, setState] = useState<AutosaveState | null>(null);
  const [session] = useState(
    () =>
      new EditorSaveSession(paperId, {
        revision,
        savedAt,
        keyOf,
        savedKey,
        callbacks: { getDoc, peekDoc, prepare, hasPendingInput },
        onState: setState,
      }),
  );
  const [recovered, setRecovered] = useState(() => session.recovered);

  useEffect(() => {
    session.setCallbacks({ getDoc, peekDoc, prepare, hasPendingInput });
  });

  useEffect(() => session.attach(), [session]);

  const resolveRecovered = (choice: "restore" | "discard") => {
    session.resolveRecovered(choice);
    setRecovered(null);
  };

  return { saver: session.saver, state: state ?? session.saver.getState(), recovered, resolveRecovered };
}
