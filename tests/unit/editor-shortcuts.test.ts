import { Editor } from "@tiptap/core";
import type { EditorView } from "@tiptap/pm/view";
import { describe, expect, it, vi } from "vitest";
import { availableBlocks, BLOCKS, formatShortcut, getBlock } from "@/components/editor/blocks";
import { BlockShortcuts, keymapKey, SHORTCUT_BLOCK_IDS } from "@/components/editor/chrome/blockShortcuts";
import { Chrome, connectChrome } from "@/components/editor/chrome/chromeStorage";
import { SHORTCUTS } from "@/components/editor/chrome/shortcuts";
import { SHORTCUT_GROUPS } from "@/components/editor/chrome/ShortcutHelp";
import { toolTitle } from "@/components/editor/chrome/ToolButton";
import type { EditorData, EditorHighlight } from "@/components/editor/EditorDataContext";
import { notesExtensions } from "@/components/editor/extensions";
import { MOVE_BLOCK_SHORTCUTS, TABLE_SHORTCUTS } from "@/components/editor/extensions/blockKeys";
import { doc, p } from "@/lib/notes/builders";

const highlight: EditorHighlight = {
  id: "hl_1",
  quote: "Quoted text",
  note: "",
  page: 4,
  sectionLabel: "Results",
  rects: [],
  createdAt: "2026-12-01T10:00:00Z",
};

function editorData(overrides: Partial<EditorData> = {}): EditorData {
  return {
    paperId: "paper-1",
    figures: [],
    highlights: [highlight],
    pdf: null,
    openPdf: () => {},
    uploadFigure: () => Promise.reject(new Error("no uploads here")),
    refreshFigures: () => Promise.resolve(),
    ...overrides,
  };
}

function makeEditor(data: EditorData | null = editorData()) {
  const editor = new Editor({
    extensions: [...notesExtensions(), Chrome, BlockShortcuts],
    content: doc(p("Some text")),
  });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  const calls = { pagePrompt: vi.fn(), quotePicker: vi.fn(), notify: vi.fn() };
  connectChrome(editor, {
    data,
    openPagePrompt: calls.pagePrompt,
    openQuotePicker: calls.quotePicker,
    notify: calls.notify,
  });
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  return { editor, calls };
}

// Mod is ⌘ where ProseMirror's keymap thinks the platform is Apple's, Ctrl elsewhere.
const apple = typeof navigator !== "undefined" && /Mac|iP(hone|[oa]d)/.test(navigator.platform);

/**
 * Feed a key combination ("Mod-Alt-G") to the editor's keymaps, as a keydown would. (The headless
 * editor has no real view: Tiptap's key handlers act on the editor, so a stand-in view will do.)
 */
function press(editor: Editor, shortcut: string): boolean {
  const parts = shortcut.split("-");
  const key = parts[parts.length - 1]!.toLowerCase();
  const mods = new Set(parts.slice(0, -1));
  const event = {
    type: "keydown",
    key,
    keyCode: key.toUpperCase().charCodeAt(0),
    altKey: mods.has("Alt"),
    shiftKey: mods.has("Shift"),
    ctrlKey: mods.has("Ctrl") || (mods.has("Mod") && !apple),
    metaKey: mods.has("Mod") && apple,
    preventDefault() {},
  } as unknown as KeyboardEvent;
  const view = { state: editor.state, dispatch: () => {}, editable: editor.isEditable } as unknown as EditorView;
  return editor.state.plugins.some((plugin) => Boolean(plugin.props.handleKeyDown?.call(plugin, view, event)));
}

const count = (editor: Editor, type: string) => {
  let n = 0;
  editor.state.doc.descendants((node) => {
    if (node.type.name === type) n++;
  });
  return n;
};

describe("block shortcut keys", () => {
  it("writes letter keys the way ProseMirror's keymap names them", () => {
    expect(keymapKey("Mod-Alt-G")).toBe("Mod-Alt-g");
    expect(keymapKey("Mod-Shift-B")).toBe("Mod-Shift-b");
    expect(keymapKey("Mod-Alt-0")).toBe("Mod-Alt-0");
    expect(keymapKey("Alt-Shift-ArrowUp")).toBe("Alt-Shift-ArrowUp");
  });

  it("gives every block a shortcut, or Markdown to type (the divider)", () => {
    for (const block of BLOCKS) {
      if (block.disabledReason) continue;
      expect(block.shortcut ?? block.typed, block.id).toBeTruthy();
    }
    expect(getBlock("divider")).toMatchObject({ typed: "---" });
    expect(getBlock("divider")?.shortcut).toBeUndefined();
    for (const id of SHORTCUT_BLOCK_IDS) expect(getBlock(id)?.shortcut, id).toBeTruthy();
  });

  it("uses each key once across the editor", () => {
    const keys = [
      ...BLOCKS.flatMap((block) => (block.shortcut ? [block.shortcut] : [])),
      ...Object.values(SHORTCUTS),
      ...Object.values(MOVE_BLOCK_SHORTCUTS),
      ...Object.values(TABLE_SHORTCUTS),
    ].map((key) => key.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("avoids keys browsers or operating systems keep for themselves", () => {
    // ⌘⌥I/J/U/C(devtools, source), ⌘⌥B (bookmarks), ⌘⌥L (downloads), ⌘⌥P (print), ⌘⌥D/H/M/W
    // (Dock, hide, minimise, close all), ⌘⌥K/E/Z/R (Firefox tools, reader view), Ctrl+Alt+T/L/D
    // (Linux terminal, lock, desktop); ⌥E/I/N/U are dead keys on Apple keyboards.
    const reserved = ["I", "J", "U", "B", "L", "P", "D", "H", "M", "W", "K", "E", "Z", "R", "T", "N"];
    for (const id of SHORTCUT_BLOCK_IDS) {
      const shortcut = getBlock(id)!.shortcut!;
      expect(shortcut, id).toMatch(/^Mod-Alt-[A-Z]$/);
      expect(reserved, id).not.toContain(shortcut.slice(-1));
    }
  });

  it("lists every block's keys in the shortcut help", () => {
    const rows = SHORTCUT_GROUPS.find((group) => group.title === "Blocks")!.rows;
    for (const block of BLOCKS) {
      const keys = block.shortcut ?? block.typed;
      if (!keys) continue;
      expect(
        rows.some((row) => row.keys === keys),
        block.id,
      ).toBe(true);
    }
    const divider = rows.find((row) => row.keys === "---")!;
    expect(divider.markdown).toBe(true);
  });

  it("shows the divider's Markdown in its tooltip and formats the others", () => {
    expect(toolTitle("Divider", undefined, true, "---")).toBe("Divider (type ---)");
    expect(toolTitle("Table", "Mod-Alt-G", true)).toBe("Table (⌘⌥G)");
    expect(formatShortcut("Mod-Alt-Q", false)).toBe("Ctrl+Alt+Q");
  });
});

describe("block shortcuts in the editor", () => {
  it.each([
    ["table", "table"],
    ["image", "figure"],
    ["footnote", "footnote"],
    ["finding", "finding"],
  ])("%s inserts a %s", (id, type) => {
    const { editor } = makeEditor();
    expect(count(editor, type)).toBe(0);
    expect(press(editor, getBlock(id)!.shortcut!)).toBe(true);
    expect(count(editor, type)).toBe(1);
    editor.destroy();
  });

  it("leaves keys that aren't shortcuts alone", () => {
    const { editor } = makeEditor();
    expect(press(editor, "Mod-Alt-X")).toBe(false);
    editor.destroy();
  });

  it("Cite page asks for the page (the chip comes on confirm)", () => {
    const { editor, calls } = makeEditor();
    expect(press(editor, getBlock("pageChip")!.shortcut!)).toBe(true);
    expect(calls.pagePrompt).toHaveBeenCalledTimes(1);
    expect(count(editor, "pageChip")).toBe(0);
    editor.destroy();
  });

  it("Quote from paper opens the picker", () => {
    const { editor, calls } = makeEditor();
    expect(press(editor, getBlock("paperQuote")!.shortcut!)).toBe(true);
    expect(calls.quotePicker).toHaveBeenCalledTimes(1);
    expect(calls.notify).not.toHaveBeenCalled();
    editor.destroy();
  });

  it("Quote from paper with nothing to quote says why, like the menus", () => {
    const data = editorData({ highlights: [], pdf: null });
    const { editor, calls } = makeEditor(data);
    const reason = availableBlocks(data, [getBlock("paperQuote")!])[0]!.disabledReason;
    expect(reason).toBeTruthy();
    expect(press(editor, getBlock("paperQuote")!.shortcut!)).toBe(true);
    expect(calls.quotePicker).not.toHaveBeenCalled();
    expect(calls.notify).toHaveBeenCalledWith("Quote from paper isn’t available", reason);
    expect(count(editor, "paperQuote")).toBe(0);
    editor.destroy();
  });

  it("does nothing while the editor is read-only or not connected to its chrome", () => {
    const readOnly = makeEditor();
    readOnly.editor.setEditable(false);
    expect(press(readOnly.editor, getBlock("table")!.shortcut!)).toBe(false);
    expect(count(readOnly.editor, "table")).toBe(0);
    readOnly.editor.destroy();

    const unconnected = makeEditor(null);
    expect(press(unconnected.editor, getBlock("table")!.shortcut!)).toBe(false);
    expect(press(unconnected.editor, getBlock("paperQuote")!.shortcut!)).toBe(false);
    expect(unconnected.calls.quotePicker).not.toHaveBeenCalled();
    unconnected.editor.destroy();
  });
});
