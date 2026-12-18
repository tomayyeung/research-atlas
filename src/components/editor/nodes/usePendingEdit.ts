"use client";

import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { peekNodeEdit, takeNodeEdit } from "../extensions/pendingEdit";

/**
 * A counter that increments when a command asked this node's editing UI to open (see
 * pendingEdit.ts); consumers open their popover / focus their field when it changes to a new
 * non-zero value.
 *
 * - The key is re-checked whenever it changes, not just on mount: ProseMirror may hand an existing
 *   node view (and its React state) to a newly inserted node of the same type.
 * - It fires two frames later because Tiptap's `focus()` command refocuses the editor in a
 *   requestAnimationFrame, which would otherwise close the popover or steal the field's focus.
 */
export function usePendingEdit(editor: Editor, key: string | null | undefined): number {
  const [checked, setChecked] = useState(() => ({ key, requested: peekNodeEdit(editor, key) }));
  const [token, setToken] = useState(0);
  if (checked.key !== key) setChecked({ key, requested: peekNodeEdit(editor, key) });

  useEffect(() => {
    if (!checked.requested) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        takeNodeEdit(editor, checked.key);
        setToken((t) => t + 1);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, checked]);

  return token;
}

/** Returns true once for each new non-zero `token` (call during render; it updates state). */
export function useTokenTrigger(token: number): boolean {
  const [handled, setHandled] = useState(0);
  if (token !== 0 && token !== handled) {
    setHandled(token);
    return true;
  }
  return false;
}
