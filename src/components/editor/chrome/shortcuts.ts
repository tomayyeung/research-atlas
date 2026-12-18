"use client";

import { useSyncExternalStore } from "react";
import { formatShortcut } from "../blocks";

/** Keyboard shortcuts of the editor, in Tiptap key notation (shown via `formatShortcut`). */
export const SHORTCUTS = {
  undo: "Mod-Z",
  redo: "Mod-Shift-Z",
  bold: "Mod-B",
  italic: "Mod-I",
  underline: "Mod-U",
  strike: "Mod-Shift-X",
  code: "Mod-E",
  highlight: "Mod-Shift-H",
  link: "Mod-K",
  save: "Mod-S",
} as const;

const subscribe = () => () => {};
const isApplePlatform = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/** Whether to show ⌘-style shortcuts. False while server rendering and hydrating. */
export function useIsApple(): boolean {
  return useSyncExternalStore(subscribe, isApplePlatform, () => false);
}

/** "Bold (⌘B)" — tooltip text for a button with a shortcut. */
export function withShortcut(label: string, shortcut: string | undefined, apple: boolean): string {
  return shortcut ? `${label} (${formatShortcut(shortcut, apple)})` : label;
}

/** "10:42" in the viewer's time zone. */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
