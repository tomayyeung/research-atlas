"use client";

import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import type { AutosaveState } from "./autosaver";
import { SaveIndicator } from "./SaveIndicator";

/** "pdf": leaving for the PDF viewer (from the From the paper panel or a page chip). */
export type LeaveAction = "back" | "cancel" | "done" | "pdf";

/** Dark editor bar (design 52:1185): Back to entry, paper title, save state, Preview / Cancel / Done. */
export function EditorBar({
  title,
  saveState,
  notesExist,
  preview,
  busy,
  onBack,
  onTogglePreview,
  onCancel,
  onDone,
  onReload,
  onKeepMine,
  onRetry,
}: {
  title: string;
  saveState: AutosaveState;
  notesExist: boolean;
  preview: boolean;
  /** The leave action in progress, if any (its button shows progress, the others are disabled). */
  busy: LeaveAction | null;
  onBack: () => void;
  onTogglePreview: () => void;
  onCancel: () => void;
  onDone: () => void;
  onReload: () => void;
  onKeepMine: () => void;
  /** Retry a failed save now. */
  onRetry: () => void;
}) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-3 bg-chrome pr-4 pl-3">
      <button
        type="button"
        onClick={onBack}
        disabled={busy !== null}
        className="inline-flex shrink-0 items-center gap-1.5 py-[5px] pr-2 pl-1.5 text-label text-chrome-fg hover:bg-chrome-2 disabled:cursor-wait disabled:opacity-60"
      >
        <Icon name="arrow-left" size={14} />
        Back to entry
      </button>
      <span aria-hidden className="h-[22px] w-px shrink-0 bg-chrome-muted" />
      {/* Shrinks first (title truncates) so the save state and its time stay readable. */}
      <div className="flex min-w-0 shrink-[1000] flex-col">
        <p className="text-overline text-chrome-muted uppercase">Editing notes</p>
        <h1 className="truncate text-title text-chrome-fg" title={title}>
          {title}
        </h1>
      </div>
      <div className="min-w-6 flex-1" />
      <SaveIndicator
        state={saveState}
        notesExist={notesExist}
        onReload={onReload}
        onKeepMine={onKeepMine}
        onRetry={onRetry}
      />
      <div className="flex shrink-0 items-center gap-3">
        <Button
          icon="eye"
          aria-pressed={preview}
          onClick={onTogglePreview}
          disabled={busy !== null}
          title={preview ? "Back to editing" : "Preview the notes as they appear on the entry page"}
          className="aria-pressed:bg-selected"
        >
          Preview
        </Button>
        <Button onClick={onCancel} disabled={busy !== null} title="Leave without keeping this session’s changes">
          {busy === "cancel" ? "Discarding…" : "Cancel"}
        </Button>
        <Button
          variant="primary"
          icon="check"
          onClick={onDone}
          disabled={busy !== null}
          title="Save and go back to the entry"
        >
          {busy === "done" ? "Saving…" : "Done"}
        </Button>
      </div>
    </header>
  );
}
