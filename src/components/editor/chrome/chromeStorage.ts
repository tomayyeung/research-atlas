import { Extension, type Editor } from "@tiptap/core";
import type { EditorData } from "../EditorDataContext";

/**
 * What the chrome's extensions need from React: the paper data, the link popover and the page prompt. Kept in the
 * editor's own storage (see `connectChrome`), so it always belongs to the live editor instance.
 */
export type ChromeStorage = {
  data: EditorData | null;
  openLink: () => void;
  /** Ask for a page number at the caret, then insert a page chip ("Page citation" block). */
  openPagePrompt: (() => void) | null;
};

declare module "@tiptap/core" {
  interface Storage {
    chrome: ChromeStorage;
  }
}

export const Chrome = Extension.create<object, ChromeStorage>({
  name: "chrome",

  addStorage() {
    return { data: null, openLink: () => {}, openPagePrompt: null };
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
