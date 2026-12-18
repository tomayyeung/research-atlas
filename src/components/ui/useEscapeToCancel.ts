"use client";

import { useEffect, type RefObject } from "react";

/**
 * Let Escape cancel an inline edit (a rename, a "new type" form) instead of closing the dialog or
 * popover around it. Radix listens for Escape on `document` in the capture phase, so this listens
 * on `window`, which comes first, and only while focus is inside `ref` and `active` is true.
 */
export function useEscapeToCancel(ref: RefObject<HTMLElement | null>, active: boolean, onCancel: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      if (!ref.current?.contains(document.activeElement)) return;
      event.stopPropagation();
      event.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [ref, active, onCancel]);
}
