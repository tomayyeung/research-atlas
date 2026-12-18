"use client";

import { useState } from "react";

/**
 * Local state for a text field that edits a node attribute on every keystroke. The field keeps
 * its own value (so the caret never jumps while the change round-trips through ProseMirror) and
 * resets when the attribute changes from elsewhere (undo, the Markdown view).
 */
export function useDraft(value: string, commit: (next: string) => void): [string, (next: string) => void] {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  return [
    draft,
    (next) => {
      setDraft(next);
      setSeen(next);
      commit(next);
    },
  ];
}
