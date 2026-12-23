import { Extension, type Editor } from "@tiptap/core";
import type { EditorData } from "../EditorDataContext";

/**
 * What the chrome's extensions need from React: the paper data, the link popover, the page prompt,
 * the quote picker and toasts. Kept in the editor's own storage (see `connectChrome`), so it always belongs to the live editor instance.
 */
export type ChromeStorage = {
  data: EditorData | null;
  openLink: () => void;
  /** Ask for a page number at the caret, then insert a page chip ("Page citation" block). */
  openPagePrompt: (() => void) | null;
  /** Pick a saved highlight at the caret and insert it as a quote ("Quote from paper" block). */
  openQuotePicker: (() => void) | null;
  /** Tell the user why a block's key shortcut did nothing (a toast). */
  notify: ((title: string, description?: string) => void) | null;
};

declare module "@tiptap/core" {
  interface Storage {
    chrome: ChromeStorage;
  }
}

export const Chrome = Extension.create<object, ChromeStorage>({
  name: "chrome",

  addStorage() {
    return { data: null, openLink: () => {}, openPagePrompt: null, openQuotePicker: null, notify: null };
  },

  addKeyboardShortcuts() {
    return {
      "Mod-k": () => {
        this.storage.openLink();
        return true;
      },
    };
  },
});

export function chromeData(editor: Editor): EditorData | null {
  return editor.storage.chrome.data;
}

/** Hand the latest paper data and callbacks to the editor's chrome extensions. */
export function connectChrome(editor: Editor, values: Partial<ChromeStorage>) {
  Object.assign(editor.storage.chrome, values);
}
