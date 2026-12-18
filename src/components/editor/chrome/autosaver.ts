import type { NotesDoc } from "@/lib/notes/schema";

/**
 * Autosave state machine for the notes editor (framework-free so it can be unit tested).
 *
 * - Every local edit calls `change()`. A save runs 1.5 s after the last edit, and at the latest
 *   10 s after the first unsaved one, so a long burst of typing still gets saved.
 * - An "edit" that leaves the document as it was last saved (by normalized comparison, `keyOf`)
 *   is not a change: clicking, id repairs or an added trailing paragraph never save anything.
 * - Only one request is in flight. Edits made meanwhile are saved by a follow-up request.
 * - Failures retry with backoff (at most 15 s apart); going back online, focusing the window or
 *   "Retry now" retries at once. A document the server would refuse (`validate`) isn't sent: the
 *   reason is shown and the next edit tries again. A signed-out session waits for the user to sign
 *   in again (in another tab) and retries on focus.
 * - A revision conflict (another tab or device saved) stops autosaving until the user picks
 *   "Keep mine" (`keepMine`, which keeps the other save in History) or reloads.
 */

/** Why a save happens: autosave, Done, or Back to entry (session end). */
export type SnapshotKind = "auto" | "done" | "leave";

export type SaveResponse =
  | { ok: true; revision: number; savedAt: string }
  | {
      ok: false;
      error: string;
      conflict?: true;
      currentRevision?: number;
      /** The server refused the document itself: retrying the same doc won't help. */
      invalid?: true;
      /** The session ended (signed out). */
      signedOut?: true;
      /** The request didn't reach the server: no connection ("offline") or server unreachable. */
      unreachable?: true;
    };

export type SaveRequest = {
  doc: NotesDoc;
  expectedRevision: number;
  snapshot: SnapshotKind;
  /** Overwrite the server's doc, keeping it in History ("Keep mine", restoring a local draft). */
  overwrite?: true;
};

export type AutosavePhase =
  /** Everything is saved (or nothing was edited). */
  | "clean"
  /** Edits are waiting for the debounce. */
  | "dirty"
  | "saving"
  /** The last attempt failed; another is scheduled. */
  | "retrying"
  /** The document can't be saved as it is (e.g. a footnote over the length limit). */
  | "invalid"
  /** The session ended: sign in again (in another tab) and saving resumes. */
  | "signedOut"
  /** Another tab or device saved first. Autosave is paused until the user decides. */
  | "conflict";

export type FailureKind = "offline" | "unreachable" | "server";

export type AutosaveState = {
  phase: AutosavePhase;
  /** Revision to send as expectedRevision on the next save. */
  revision: number;
  /** Time of the last successful save (or of the server's last edit before this session). */
  savedAt: string | null;
  /** Why the last attempt failed (phases "retrying", "invalid", "signedOut"). */
  failure: { kind: FailureKind; message: string } | null;
  /** The revision another tab or device saved (phase "conflict"). */
  conflictRevision: number | null;
};

export type FlushResult = { ok: true } | { ok: false; conflict: boolean; error: string };

export type AutosaverOptions = {
  revision: number;
  savedAt: string | null;
  /** The document to save. May do work first (e.g. parse pending Markdown); read when a save starts. */
  getDoc: () => NotesDoc;
  /** The document as it is now, without side effects (for "did anything change?" checks). Defaults to getDoc. */
  peekDoc?: () => NotesDoc;
  /** Canonical key of a document: two docs with the same key are the same notes. */
  keyOf?: (doc: NotesDoc) => string;
  /** Key of the document the server has now (the one the editor opened). */
  savedKey?: string | null;
  /** Why a document can't be saved (shown to the user), or null if it can. */
  validate?: (doc: NotesDoc) => string | null;
  save: (request: SaveRequest) => Promise<SaveResponse>;
  onState: (state: AutosaveState) => void;
  /** Called for every recorded local edit (e.g. to keep a local draft). */
  onLocalChange?: () => void;
  debounceMs?: number;
  maxWaitMs?: number;
  retryDelaysMs?: number[];
  isOnline?: () => boolean;
};

/**
 * Edits that live outside the document until they're committed (e.g. a footnote popover's text
 * between debounced updates). Registered flushers run before anything reads the document for an
 * unload, a hide or a save, so nothing typed is missed.
 */
const pendingFlushers = new Set<() => void>();

export function registerPendingEdit(flush: () => void): () => void {
  pendingFlushers.add(flush);
  return () => {
    pendingFlushers.delete(flush);
  };
}

export function flushPendingEdits() {
  for (const flush of [...pendingFlushers]) flush();
}

export const AUTOSAVE_DEBOUNCE_MS = 1500;
const MAX_WAIT_MS = 10_000;
const RETRY_DELAYS_MS = [2000, 5000, 10_000, 15_000];
export const NETWORK_ERROR = "Couldn't reach the server.";
const CONFLICT_ERROR = "These notes were changed in another tab or device.";

type ResolvedOptions = Required<
  Pick<
    AutosaverOptions,
    "getDoc" | "peekDoc" | "save" | "onState" | "debounceMs" | "maxWaitMs" | "retryDelaysMs" | "isOnline"
  >
> &
  Pick<AutosaverOptions, "keyOf" | "validate" | "onLocalChange">;

export class Autosaver {
  private state: AutosaveState;
  private readonly options: ResolvedOptions;
  /** Count of local edits, and how many of them the server has. */
  private edits = 0;
  private savedEdits = 0;
  private savedKey: string | null;
  private firstUnsavedAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<FlushResult> | null = null;
  private attempts = 0;
  private paused = false;
  /** No timers (the editor is hidden or gone); explicit flushes still work. */
  private suspended = false;
  /** The next save overwrites the server's doc (kept in History). Cleared once a save succeeds. */
  private overwritePending = false;

  constructor(options: AutosaverOptions) {
    this.state = {
      phase: "clean",
      revision: options.revision,
      savedAt: options.savedAt,
      failure: null,
      conflictRevision: null,
    };
    this.savedKey = options.savedKey ?? null;
    this.options = {
      getDoc: options.getDoc,
      peekDoc: options.peekDoc ?? options.getDoc,
      keyOf: options.keyOf,
      validate: options.validate,
      save: options.save,
      onState: options.onState,
      onLocalChange: options.onLocalChange,
      debounceMs: options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS,
      maxWaitMs: options.maxWaitMs ?? MAX_WAIT_MS,
      retryDelaysMs: options.retryDelaysMs ?? RETRY_DELAYS_MS,
      isOnline: options.isOnline ?? (() => typeof navigator === "undefined" || navigator.onLine),
    };
  }

  getState(): AutosaveState {
    return this.state;
  }

  /** Local edits the server doesn't have yet. */
  hasUnsavedChanges(): boolean {
    return this.edits > this.savedEdits;
  }

  /** Whether `doc` is what the server has (by `keyOf`); false when that can't be told. */
  isSaved(doc: NotesDoc): boolean {
    const { keyOf } = this.options;
    return Boolean(keyOf) && this.savedKey !== null && keyOf!(doc) === this.savedKey;
  }

  /** Record a local edit and schedule a save. */
  change() {
    // An "edit" that leaves the saved document as it is (selection, normalization) isn't one.
    if (this.state.phase === "clean" && !this.inFlight && !this.overwritePending) {
      if (this.isSaved(this.options.peekDoc())) return;
    }
    this.edits += 1;
    this.firstUnsavedAt ??= Date.now();
    this.options.onLocalChange?.();
    if (this.paused || this.inFlight) return;
    const { phase } = this.state;
    if (phase === "conflict" || phase === "retrying" || phase === "signedOut") return;
    this.set({ phase: "dirty", failure: null });
    this.schedule(this.debounceDelay());
  }

  /**
   * Save now. "auto" saves only when there are unsaved edits; "done" and "leave" always save (the
   * server keeps a version for them). Waits for a save already in flight first. Does nothing while
   * paused.
   */
  async flush(snapshot: SnapshotKind = "auto"): Promise<FlushResult> {
    while (this.inFlight) await this.inFlight;
    if (this.paused) return { ok: true };
    if (this.state.phase === "conflict") return { ok: false, conflict: true, error: CONFLICT_ERROR };
    if (snapshot === "auto" && !this.hasUnsavedChanges()) return { ok: true };
    return this.run(snapshot);
  }

  /** Resolve a conflict by overwriting the other save with this document (the other is kept in History). */
  async keepMine(): Promise<FlushResult> {
    if (this.state.phase !== "conflict" || this.state.conflictRevision === null) return { ok: true };
    return this.overwrite(this.state.conflictRevision);
  }

  /**
   * Save this document over whatever the server has at `revision`, keeping the server's doc in
   * History. Used by "Keep mine" and by restoring a local draft whose base revision moved on.
   */
  async overwrite(revision: number): Promise<FlushResult> {
    while (this.inFlight) await this.inFlight;
    this.overwritePending = true;
    this.set({ phase: "dirty", revision, conflictRevision: null, failure: null });
    // Saving the same document again must still overwrite the server's.
    if (!this.hasUnsavedChanges()) this.edits += 1;
    if (this.paused) return { ok: true };
    return this.run("auto");
  }

  /** Try a failed save again now (connection back, window focused, "Retry now"). */
  retryNow() {
    const { phase } = this.state;
    if ((phase === "retrying" || phase === "signedOut") && !this.inFlight && !this.paused) {
      this.clearTimer();
      void this.run("auto");
    }
  }

  /** The connection came back: retry a failed save straight away. */
  online() {
    this.retryNow();
  }

  /** Stop saving (Cancel / Reload): pending saves are dropped, later edits and flushes are ignored. */
  pause() {
    this.paused = true;
    this.clearTimer();
  }

  /** Give up the local changes (Reload, leaving without saving): stop, and no longer report them as unsaved. */
  forget() {
    this.pause();
    this.savedEdits = this.edits;
  }

  /** Undo `pause()`, e.g. when discarding failed and the user stays in the editor. */
  resume() {
    this.paused = false;
    this.reschedule();
  }

  /** The editor is hidden or gone: no more timers or retries (explicit flushes still run). */
  suspend() {
    this.suspended = true;
    this.clearTimer();
  }

  /** The editor is shown again: pick up where `suspend()` left off. */
  wake() {
    if (!this.suspended) return;
    this.suspended = false;
    if (!this.paused) this.reschedule();
  }

  /** Resolves once no save is in flight. */
  async settled(): Promise<void> {
    while (this.inFlight) await this.inFlight;
  }

  dispose() {
    this.clearTimer();
    this.paused = true;
  }

  // -------------------------------------------------------------------------

  private reschedule() {
    const { phase } = this.state;
    if (phase === "conflict" || this.inFlight) return;
    if (phase === "retrying" || phase === "signedOut") {
      this.schedule(0);
    } else if (this.hasUnsavedChanges() && phase !== "invalid") {
      this.set({ phase: "dirty" });
      this.schedule(this.options.debounceMs);
    }
  }

  private run(snapshot: SnapshotKind): Promise<FlushResult> {
    this.clearTimer();
    const request = this.attempt(snapshot);
    this.inFlight = request;
    void request.finally(() => {
      if (this.inFlight === request) this.inFlight = null;
    });
    return request;
  }

  private async attempt(snapshot: SnapshotKind): Promise<FlushResult> {
    // getDoc may record edits itself (parsing pending Markdown), so count edits after it.
    const doc = this.options.getDoc();
    const edits = this.edits;
    const overwrite = this.overwritePending;
    const key = this.options.keyOf?.(doc) ?? null;

    // Nothing to send: the server already has this document.
    if (snapshot === "auto" && !overwrite && key !== null && key === this.savedKey) {
      this.savedEdits = Math.max(this.savedEdits, edits);
      this.firstUnsavedAt = null;
      this.attempts = 0;
      this.set({ phase: "clean", failure: null });
      return { ok: true };
    }

    const invalid = this.options.validate?.(doc) ?? null;
    if (invalid !== null) {
      this.set({ phase: "invalid", failure: { kind: "server", message: invalid } });
      return { ok: false, conflict: false, error: invalid };
    }

    this.set({ phase: "saving" });

    let response: SaveResponse;
    try {
      response = await this.options.save({
        doc,
        expectedRevision: this.state.revision,
        snapshot,
        ...(overwrite ? { overwrite: true as const } : {}),
      });
    } catch {
      // The request itself failed (offline, server unreachable, server action error).
      response = { ok: false, error: NETWORK_ERROR, unreachable: true };
    }

    if (response.ok) {
      this.savedEdits = Math.max(this.savedEdits, edits);
      this.savedKey = key;
      this.overwritePending = false;
      this.attempts = 0;
      const more = this.hasUnsavedChanges();
      if (!more) this.firstUnsavedAt = null;
      this.set({
        phase: more ? "dirty" : "clean",
        revision: response.revision,
        savedAt: response.savedAt,
        failure: null,
      });
      if (more && !this.paused) this.schedule(this.debounceDelay());
      return { ok: true };
    }

    if (response.conflict) {
      this.overwritePending = false;
      this.set({
        phase: "conflict",
        conflictRevision: response.currentRevision ?? this.state.revision,
        failure: null,
      });
      return { ok: false, conflict: true, error: response.error };
    }

    if (response.invalid) {
      this.set({ phase: "invalid", failure: { kind: "server", message: response.error } });
      return { ok: false, conflict: false, error: response.error };
    }

    const delays = this.options.retryDelaysMs;
    const delay = delays[Math.min(this.attempts, delays.length - 1)]!;
    this.attempts += 1;

    if (response.signedOut) {
      this.set({ phase: "signedOut", failure: { kind: "server", message: response.error } });
      // Focus / visibility retry at once; this is the fallback.
      if (!this.paused) this.schedule(delays[delays.length - 1]!);
      return { ok: false, conflict: false, error: response.error };
    }

    const kind: FailureKind = !this.options.isOnline() ? "offline" : response.unreachable ? "unreachable" : "server";
    this.set({ phase: "retrying", failure: { kind, message: response.error } });
    if (!this.paused) this.schedule(delay);
    return { ok: false, conflict: false, error: response.error };
  }

  private debounceDelay(): number {
    const { debounceMs, maxWaitMs } = this.options;
    if (this.firstUnsavedAt === null) return debounceMs;
    const remaining = this.firstUnsavedAt + maxWaitMs - Date.now();
    return Math.max(0, Math.min(debounceMs, remaining));
  }

  private schedule(delay: number) {
    this.clearTimer();
    if (this.suspended) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.paused && !this.inFlight && !this.suspended) void this.run("auto");
    }, delay);
  }

  private clearTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(patch: Partial<AutosaveState>) {
    this.state = { ...this.state, ...patch };
    this.options.onState(this.state);
  }
}
