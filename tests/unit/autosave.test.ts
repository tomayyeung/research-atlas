import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Autosaver,
  flushPendingEdits,
  registerPendingEdit,
  type AutosaveState,
  type SaveRequest,
  type SaveResponse,
} from "@/components/editor/chrome/autosaver";
import { describeSaveState, saveTime } from "@/components/editor/chrome/SaveIndicator";
import { clearDraft, readDraft, writeDraft } from "@/components/editor/chrome/localDraft";
import { parseDelay } from "@/components/editor/MarkdownView";
import { doc, p } from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";

type Deferred = { request: SaveRequest; resolve: (r: SaveResponse) => void; reject: (e: unknown) => void };

/** An Autosaver whose save requests stay pending until the test settles them. */
function setup(
  options: {
    revision?: number;
    online?: () => boolean;
    keyed?: boolean;
    validate?: (d: NotesDoc) => string | null;
  } = {},
) {
  let current: NotesDoc = doc(p("v0"));
  const pending: Deferred[] = [];
  const states: AutosaveState[] = [];
  const saver = new Autosaver({
    revision: options.revision ?? 3,
    savedAt: null,
    getDoc: () => current,
    save: (request) =>
      new Promise<SaveResponse>((resolve, reject) => {
        pending.push({ request, resolve, reject });
      }),
    onState: (state) => states.push(state),
    isOnline: options.online,
    ...(options.keyed ? { keyOf: (d: NotesDoc) => JSON.stringify(d), savedKey: JSON.stringify(current) } : {}),
    validate: options.validate,
  });
  const edit = (text: string) => {
    current = doc(p(text));
    saver.change();
  };
  const ok = (revision: number) => ({ ok: true as const, revision, savedAt: `2026-12-15T10:${revision}0:00.000Z` });
  return { saver, pending, states, edit, ok, phase: () => saver.getState().phase };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Autosaver", () => {
  it("saves 1.5 s after the last edit, with the latest doc and revision", async () => {
    const { saver, pending, edit, ok, phase } = setup();
    edit("a");
    expect(phase()).toBe("dirty");
    await vi.advanceTimersByTimeAsync(1000);
    edit("ab");
    await vi.advanceTimersByTimeAsync(1000);
    expect(pending).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.request).toMatchObject({ expectedRevision: 3, snapshot: "auto" });
    expect(pending[0]!.request.doc).toEqual(doc(p("ab")));
    expect(phase()).toBe("saving");

    pending[0]!.resolve(ok(4));
    await settle();
    expect(phase()).toBe("clean");
    expect(saver.getState()).toMatchObject({ revision: 4, savedAt: "2026-12-15T10:40:00.000Z" });
    expect(saver.hasUnsavedChanges()).toBe(false);
  });

  it("saves at least every 10 s during continuous typing", async () => {
    const { pending, edit } = setup();
    for (let i = 0; i < 12; i++) {
      edit(`t${i}`);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(pending).toHaveLength(1);
  });

  it("does nothing without edits", async () => {
    const { saver, pending, phase } = setup();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await saver.flush()).toEqual({ ok: true });
    expect(pending).toHaveLength(0);
    expect(phase()).toBe("clean");
  });

  it("keeps one request in flight and saves edits made meanwhile afterwards", async () => {
    const { saver, pending, edit, ok, phase } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    edit("ab");
    await vi.advanceTimersByTimeAsync(5000);
    expect(pending).toHaveLength(1);

    pending[0]!.resolve(ok(4));
    await settle();
    expect(phase()).toBe("dirty");
    expect(saver.hasUnsavedChanges()).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ expectedRevision: 4 });
    expect(pending[1]!.request.doc).toEqual(doc(p("ab")));
    pending[1]!.resolve(ok(5));
    await settle();
    expect(phase()).toBe("clean");
  });

  it("flush saves immediately and waits for a request already in flight", async () => {
    const { saver, pending, edit, ok } = setup();
    edit("a");
    const first = saver.flush();
    expect(pending).toHaveLength(1);
    edit("ab");
    const second = saver.flush();
    pending[0]!.resolve(ok(4));
    await settle();
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(ok(5));
    expect(await first).toEqual({ ok: true });
    expect(await second).toEqual({ ok: true });
    expect(saver.getState().revision).toBe(5);
  });

  it("'done' always saves, with the done snapshot", async () => {
    const { saver, pending, ok } = setup();
    const result = saver.flush("done");
    expect(pending[0]!.request.snapshot).toBe("done");
    pending[0]!.resolve(ok(4));
    expect(await result).toEqual({ ok: true });
  });

  it("retries with backoff after errors and reports offline", async () => {
    let online = false;
    const { saver, pending, edit, ok, phase } = setup({ online: () => online });
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.reject(new TypeError("Failed to fetch"));
    await settle();
    expect(phase()).toBe("retrying");
    expect(saver.getState().failure).toEqual({ kind: "offline", message: "Couldn't reach the server." });

    await vi.advanceTimersByTimeAsync(1999);
    expect(pending).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(pending).toHaveLength(2);

    online = true;
    pending[1]!.resolve({ ok: false, error: "Couldn't save your notes. Try again." });
    await settle();
    expect(saver.getState().failure).toEqual({ kind: "server", message: "Couldn't save your notes. Try again." });
    await vi.advanceTimersByTimeAsync(4999);
    expect(pending).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(pending).toHaveLength(3);
    pending[2]!.resolve(ok(4));
    await settle();
    expect(phase()).toBe("clean");
    expect(saver.getState().failure).toBeNull();
  });

  it("retries at once when the connection comes back", async () => {
    let online = false;
    const { saver, pending, edit } = setup({ online: () => online });
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.reject(new TypeError("Failed to fetch"));
    await settle();
    online = true;
    saver.online();
    expect(pending).toHaveLength(2);
  });

  it("stops on a conflict until the user keeps their version", async () => {
    const { saver, pending, edit, ok, phase } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.resolve({ ok: false, error: "Changed elsewhere", conflict: true, currentRevision: 9 });
    await settle();
    expect(phase()).toBe("conflict");
    expect(saver.getState().conflictRevision).toBe(9);

    edit("ab");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(1);
    expect(await saver.flush()).toMatchObject({ ok: false, conflict: true });

    const kept = saver.keepMine();
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ expectedRevision: 9 });
    expect(pending[1]!.request.doc).toEqual(doc(p("ab")));
    pending[1]!.resolve(ok(10));
    expect(await kept).toEqual({ ok: true });
    expect(phase()).toBe("clean");
  });

  it("keepMine overwrites even when nothing changed after the conflict", async () => {
    const { saver, pending, edit } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.resolve({ ok: false, error: "Changed elsewhere", conflict: true, currentRevision: 9 });
    await settle();
    void saver.keepMine();
    expect(pending).toHaveLength(2);
  });

  it("pause drops scheduled saves and ignores later edits; resume picks them up", async () => {
    const { saver, pending, edit } = setup();
    edit("a");
    saver.pause();
    edit("ab");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(0);
    expect(saver.hasUnsavedChanges()).toBe(true);
    saver.resume();
    await vi.advanceTimersByTimeAsync(1500);
    expect(pending).toHaveLength(1);
  });

  it("flush does nothing while paused (so leaving after Cancel can't re-save discarded edits)", async () => {
    const { saver, pending, edit } = setup();
    edit("a");
    saver.pause();
    expect(await saver.flush()).toEqual({ ok: true });
    expect(await saver.flush("done")).toEqual({ ok: true });
    expect(pending).toHaveLength(0);
  });

  it("forget drops local changes: nothing unsaved, nothing saved", async () => {
    const { saver, pending, edit } = setup();
    edit("a");
    saver.forget();
    expect(saver.hasUnsavedChanges()).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(0);
  });

  it("settled waits for the request in flight", async () => {
    const { saver, pending, edit, ok } = setup();
    edit("a");
    void saver.flush();
    let done = false;
    void saver.settled().then(() => (done = true));
    await settle();
    expect(done).toBe(false);
    pending[0]!.resolve(ok(4));
    await settle();
    expect(done).toBe(true);
  });

  it("ignores 'edits' that leave the saved document as it was (clicks, normalization)", async () => {
    const { saver, pending, edit, phase } = setup({ keyed: true });
    edit("v0");
    expect(phase()).toBe("clean");
    expect(saver.hasUnsavedChanges()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(pending).toHaveLength(0);
  });

  it("doesn't send a document that went back to the saved one before the save", async () => {
    const { saver, pending, edit, phase } = setup({ keyed: true });
    edit("a");
    edit("v0");
    await vi.advanceTimersByTimeAsync(1500);
    expect(pending).toHaveLength(0);
    expect(phase()).toBe("clean");
    expect(saver.hasUnsavedChanges()).toBe(false);
  });

  it("'done' and 'leave' still save an unchanged document (the server keeps the version)", async () => {
    const { saver, pending, ok } = setup({ keyed: true });
    const result = saver.flush("leave");
    expect(pending[0]!.request.snapshot).toBe("leave");
    pending[0]!.resolve(ok(4));
    expect(await result).toEqual({ ok: true });
  });

  it("doesn't send a document the server would refuse; says why; the next edit tries again", async () => {
    let reason: string | null = "Can’t save: a footnote is longer than 5,000 characters.";
    const { saver, pending, edit, phase, ok } = setup({ validate: () => reason });
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    expect(pending).toHaveLength(0);
    expect(phase()).toBe("invalid");
    expect(saver.getState().failure?.message).toBe(reason);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(0);
    expect(saver.hasUnsavedChanges()).toBe(true);

    reason = null;
    edit("ab");
    expect(phase()).toBe("dirty");
    await vi.advanceTimersByTimeAsync(1500);
    expect(pending).toHaveLength(1);
    pending[0]!.resolve(ok(4));
    await settle();
    expect(phase()).toBe("clean");
  });

  it("stops retrying when the server refuses the document", async () => {
    const { saver, pending, edit, phase } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.resolve({
      ok: false,
      error: "Can’t save: a figure caption is longer than 2,000 characters.",
      invalid: true,
    });
    await settle();
    expect(phase()).toBe("invalid");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(1);
    // Done tries once more (the user may have fixed it) and reports the reason.
    const done = saver.flush("done");
    pending[1]!.resolve({
      ok: false,
      error: "Can’t save: a figure caption is longer than 2,000 characters.",
      invalid: true,
    });
    expect(await done).toMatchObject({ ok: false, error: expect.stringMatching(/figure caption/) });
  });

  it("waits for a new sign-in when signed out, and retries on retryNow", async () => {
    const { saver, pending, edit, phase, ok } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.resolve({ ok: false, error: "Your session has ended. Sign in again.", signedOut: true });
    await settle();
    expect(phase()).toBe("signedOut");
    edit("ab");
    expect(phase()).toBe("signedOut");
    saver.retryNow();
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request.doc).toEqual(doc(p("ab")));
    pending[1]!.resolve(ok(4));
    await settle();
    expect(phase()).toBe("clean");
  });

  it("tells server errors from an unreachable server, and backs off at most 15 s", async () => {
    const { saver, pending, edit } = setup({ online: () => true });
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.reject(new TypeError("Failed to fetch"));
    await settle();
    expect(saver.getState().failure?.kind).toBe("unreachable");
    for (const delay of [2000, 5000, 10_000, 15_000, 15_000]) {
      const before = pending.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(pending).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(pending).toHaveLength(before + 1);
      pending[pending.length - 1]!.resolve({ ok: false, error: "The server had a problem saving your notes." });
      await settle();
      expect(saver.getState().failure?.kind).toBe("server");
    }
  });

  it("keepMine asks the server to keep the overwritten version, until a save succeeds", async () => {
    const { saver, pending, edit, ok } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.resolve({ ok: false, error: "Changed elsewhere", conflict: true, currentRevision: 9 });
    await settle();
    void saver.keepMine();
    expect(pending[1]!.request).toMatchObject({ expectedRevision: 9, overwrite: true });
    pending[1]!.reject(new TypeError("Failed to fetch"));
    await settle();
    await vi.advanceTimersByTimeAsync(2000);
    expect(pending[2]!.request).toMatchObject({ expectedRevision: 9, overwrite: true });
    pending[2]!.resolve(ok(10));
    await settle();
    edit("ab");
    await vi.advanceTimersByTimeAsync(1500);
    expect(pending[3]!.request.overwrite).toBeUndefined();
  });

  it("overwrite saves over a given revision even without new edits (restoring a local draft)", async () => {
    const { saver, pending } = setup({ keyed: true });
    void saver.overwrite(7);
    expect(pending[0]!.request).toMatchObject({ expectedRevision: 7, overwrite: true });
  });

  it("suspend stops background retries but not explicit flushes; wake resumes", async () => {
    const { saver, pending, edit } = setup();
    edit("a");
    await vi.advanceTimersByTimeAsync(1500);
    pending[0]!.reject(new TypeError("Failed to fetch"));
    await settle();
    saver.suspend();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(1);
    void saver.flush("leave");
    expect(pending).toHaveLength(2);
    pending[1]!.reject(new TypeError("Failed to fetch"));
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pending).toHaveLength(2);
    saver.wake();
    await settle();
    expect(pending).toHaveLength(3);
  });

  it("runs registered pending-edit flushers on demand", () => {
    const flushed: string[] = [];
    const off = registerPendingEdit(() => flushed.push("footnote"));
    flushPendingEdits();
    off();
    flushPendingEdits();
    expect(flushed).toEqual(["footnote"]);
  });
});

describe("save indicator text", () => {
  const base: AutosaveState = { phase: "clean", revision: 1, savedAt: null, failure: null, conflictRevision: null };
  const now = new Date(2026, 11, 15, 14, 30);
  const at = (d: number, h: number, m: number, y = 2026) => new Date(y, 11, d, h, m).toISOString();

  it("shows a date when the last save wasn't today", () => {
    expect(saveTime(at(15, 10, 42), now)).toBe("10:42");
    expect(saveTime(at(8, 10, 42), now)).toBe("8 Dec 10:42");
    expect(saveTime(at(8, 10, 42, 2025), now)).toBe("8 Dec 2025 10:42");
    expect(describeSaveState({ ...base, savedAt: at(15, 10, 42) }, true, now).text).toBe("All changes saved · 10:42");
    expect(describeSaveState({ ...base, savedAt: at(8, 10, 42) }, true, now).text).toBe("Saved · 8 Dec 10:42");
  });

  it("says why a save can't happen", () => {
    const failure = (kind: "offline" | "unreachable" | "server", message = "x") => ({ kind, message });
    expect(describeSaveState({ ...base, phase: "retrying", failure: failure("offline") }, true).text).toBe(
      "Offline — will retry",
    );
    expect(describeSaveState({ ...base, phase: "retrying", failure: failure("unreachable") }, true).text).toMatch(
      /Can’t reach the server/,
    );
    expect(describeSaveState({ ...base, phase: "retrying", failure: failure("server") }, true).text).toMatch(
      /server error/,
    );
    const invalid = "Can’t save: a footnote is longer than 5,000 characters.";
    expect(describeSaveState({ ...base, phase: "invalid", failure: failure("server", invalid) }, true).text).toBe(
      invalid,
    );
    expect(describeSaveState({ ...base, phase: "signedOut" }, true).text).toMatch(/signed out.*kept on this device/);
  });
});

describe("local draft", () => {
  it("stores, reads back and clears a paper's unsaved document", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
    try {
      const draft = { doc: doc(p("unsaved")), baseRevision: 3, updatedAt: "2026-12-15T10:00:00.000Z" };
      expect(readDraft("paper-1")).toBeNull();
      expect(writeDraft("paper-1", draft)).toBe(true);
      expect(readDraft("paper-1")).toEqual(draft);
      expect(readDraft("paper-2")).toBeNull();
      store.set("research-atlas:notes-draft:paper-2", "{not json");
      expect(readDraft("paper-2")).toBeNull();
      clearDraft("paper-1");
      expect(readDraft("paper-1")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Markdown view parse delay", () => {
  it("grows with the text, from 400 ms to 1.5 s", () => {
    expect(parseDelay("short")).toBe(400);
    expect(parseDelay("x".repeat(16_000))).toBe(900);
    expect(parseDelay("x".repeat(200_000))).toBe(1500);
  });
});
