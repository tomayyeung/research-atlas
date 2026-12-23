import { Extension, type Editor } from "@tiptap/core";
import { availableBlocks, BLOCKS, type BlockAction } from "../blocks";

/**
 * Blocks whose key shortcut (`BlockAction.shortcut`) is bound here. The other blocks' shortcuts
 * come with their Tiptap extensions (paragraph, headings, lists, quote, code block).
 */
export const SHORTCUT_BLOCK_IDS: readonly string[] = [
  "table",
  "image",
  "footnote",
  "finding",
  "pageChip",
  "paperQuote",
];

/**
 * "Mod-Alt-G" (how the catalog writes it, for display) → "Mod-Alt-g": ProseMirror keymaps name
 * letter keys in lower case (Shift combinations still match through the key code).
 */
export function keymapKey(shortcut: string): string {
  const parts = shortcut.split("-");
  const key = parts[parts.length - 1]!;
  if (key.length === 1) parts[parts.length - 1] = key.toLowerCase();
  return parts.join("-");
}

/**
 * A block's key shortcut: the same action as choosing it from the toolbar or the `/` menu. A
 * block that can't be used with this paper's data (e.g. Quote from paper with nothing to quote)
 * does nothing but say why. Returns whether the key was handled.
 */
export function runBlockShortcut(editor: Editor, block: BlockAction): boolean {
  const chrome = editor.storage.chrome;
  const data = chrome?.data ?? null;
  if (!data || !editor.isEditable) return false;
  const reason = availableBlocks(data, [block])[0]?.disabledReason;
  if (reason) {
    chrome?.notify?.(`${block.title} isn’t available`, reason);
    return true;
  }
  block.run(editor, data);
  return true;
}

/** Key shortcuts for the blocks Tiptap has none for (table, image, footnote, finding, page citation, quote from paper). */
export const BlockShortcuts = Extension.create({
  name: "blockShortcuts",

  addKeyboardShortcuts() {
    const keys: Record<string, () => boolean> = {};
    for (const block of BLOCKS) {
      if (block.shortcut && SHORTCUT_BLOCK_IDS.includes(block.id)) {
        keys[keymapKey(block.shortcut)] = () => runBlockShortcut(this.editor, block);
      }
    }
    return keys;
  },
});
