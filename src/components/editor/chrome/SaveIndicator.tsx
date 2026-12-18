"use client";

import clsx from "clsx";
import type { AutosaveState } from "./autosaver";
import { clockTime } from "./shortcuts";

const chromeButton =
  "inline-flex h-6 items-center border border-chrome-line px-2 text-label text-chrome-fg hover:bg-chrome-2 disabled:cursor-not-allowed disabled:opacity-50";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** "10:42" for today, "8 Dec 10:42" for another day this year, "8 Dec 2025 10:42" otherwise (local time). */
export function saveTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (dayKey(date) === dayKey(now)) return clockTime(iso);
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return `${date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`} ${clockTime(iso)}`;
}

export const SIGNED_OUT_TEXT =
  "You’ve been signed out — sign in again in another tab; your changes are kept on this device";

type Tone = "ok" | "neutral" | "error";

export function describeSaveState(
  state: AutosaveState,
  notesExist: boolean,
  now: Date = new Date(),
): { text: string; tone: Tone; detail?: string } {
  switch (state.phase) {
    case "clean":
      if (state.savedAt) {
        const time = saveTime(state.savedAt, now);
        const today = dayKey(new Date(state.savedAt)) === dayKey(now);
        return { text: today ? `All changes saved · ${time}` : `Saved · ${time}`, tone: "ok" };
      }
      return notesExist
        ? { text: "All changes saved", tone: "ok" }
        : { text: "Not saved yet · starts when you write", tone: "neutral" };
    case "dirty":
      return { text: "Unsaved changes", tone: "neutral" };
    case "saving":
      return { text: "Saving…", tone: "neutral" };
    case "retrying": {
      const kind = state.failure?.kind ?? "server";
      const text =
        kind === "offline"
          ? "Offline — will retry"
          : kind === "unreachable"
            ? "Can’t reach the server — retrying"
            : "Couldn’t save — server error, retrying";
      return {
        text,
        tone: "error",
        detail: `${state.failure?.message ?? ""} Your changes are kept on this device.`.trim(),
      };
    }
    case "invalid":
      return {
        text: state.failure?.message ?? "Can’t save the notes as they are.",
        tone: "error",
        detail: "Fix this and saving resumes. Your changes are kept on this device.",
      };
    case "signedOut":
      return { text: SIGNED_OUT_TEXT, tone: "error" };
    case "conflict":
      return { text: "Changed in another tab or device", tone: "error" };
  }
}

/** Save state in the editor bar: a status square and text, plus retry / conflict choices. */
export function SaveIndicator({
  state,
  notesExist,
  onReload,
  onKeepMine,
  onRetry,
}: {
  state: AutosaveState;
  notesExist: boolean;
  onReload: () => void;
  onKeepMine: () => void;
  onRetry: () => void;
}) {
  const { text, tone, detail } = describeSaveState(state, notesExist);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <p
        role="status"
        title={detail ? `${text}. ${detail}` : text}
        className="flex min-w-0 items-center gap-1.5 text-body-sm text-chrome-muted"
      >
        <span
          aria-hidden
          className={clsx(
            "size-[7px] shrink-0",
            tone === "ok" ? "bg-ok" : tone === "neutral" ? "bg-draft" : "bg-error",
          )}
        />
        {state.phase === "signedOut" ? (
          <span className="truncate">
            You’ve been signed out —{" "}
            <a href="/login" target="_blank" rel="noopener" className="text-chrome-fg underline">
              sign in again in another tab
            </a>
            ; your changes are kept on this device
          </span>
        ) : (
          <span className="truncate" suppressHydrationWarning>
            {text}
          </span>
        )}
      </p>
      {(state.phase === "retrying" || state.phase === "signedOut") && (
        <button type="button" className={clsx(chromeButton, "shrink-0")} onClick={onRetry}>
          Retry now
        </button>
      )}
      {state.phase === "conflict" && (
        <span className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className={chromeButton}
            onClick={onReload}
            title="Load the version saved elsewhere. Changes made here since then are lost."
          >
            Reload
          </button>
          <button
            type="button"
            className={chromeButton}
            onClick={onKeepMine}
            title="Save this version over the one saved elsewhere. That version is kept in History."
          >
            Keep mine
          </button>
        </span>
      )}
    </div>
  );
}
