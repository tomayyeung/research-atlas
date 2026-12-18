"use client";

import { formatShortcut } from "../blocks";
import { MOVE_BLOCK_SHORTCUTS, TABLE_SHORTCUTS } from "../extensions/blockKeys";
import { SHORTCUTS, useIsApple } from "./shortcuts";

type Row = { label: string; keys: string; markdown?: boolean };

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Text",
    rows: [
      { label: "Bold", keys: SHORTCUTS.bold },
      { label: "Italic", keys: SHORTCUTS.italic },
      { label: "Underline", keys: SHORTCUTS.underline },
      { label: "Strikethrough", keys: SHORTCUTS.strike },
      { label: "Inline code", keys: SHORTCUTS.code },
      { label: "Highlight", keys: SHORTCUTS.highlight },
      { label: "Link", keys: SHORTCUTS.link },
    ],
  },
  {
    title: "Blocks",
    rows: [
      { label: "Paragraph", keys: "Mod-Alt-0" },
      { label: "Heading 2 (new section)", keys: "Mod-Alt-2" },
      { label: "Heading 3", keys: "Mod-Alt-3" },
      { label: "Numbered list", keys: "Mod-Shift-7" },
      { label: "Bulleted list", keys: "Mod-Shift-8" },
      { label: "Checklist", keys: "Mod-Shift-9" },
      { label: "Quote", keys: "Mod-Shift-B" },
      { label: "Code block", keys: "Mod-Alt-C" },
      { label: "Add any block", keys: "/", markdown: true },
    ],
  },
  {
    title: "Editing",
    rows: [
      { label: "Undo", keys: SHORTCUTS.undo },
      { label: "Redo", keys: SHORTCUTS.redo },
      { label: "Save now", keys: SHORTCUTS.save },
      { label: "Edit the selected footnote, figure or page", keys: "Enter" },
      { label: "Move the current block up", keys: MOVE_BLOCK_SHORTCUTS.up },
      { label: "Move the current block down", keys: MOVE_BLOCK_SHORTCUTS.down },
      { label: "Move a section (in the outline)", keys: "Alt-↑ / Alt-↓", markdown: true },
    ],
  },
  {
    title: "Tables (caret in a table)",
    rows: [
      { label: "Table options menu", keys: "Toolbar › Table", markdown: true },
      { label: "Add row above", keys: TABLE_SHORTCUTS.rowAbove },
      { label: "Add row below", keys: TABLE_SHORTCUTS.rowBelow },
      { label: "Add column left", keys: TABLE_SHORTCUTS.columnLeft },
      { label: "Add column right", keys: TABLE_SHORTCUTS.columnRight },
      { label: "Delete row", keys: TABLE_SHORTCUTS.deleteRow },
      { label: "Delete column", keys: TABLE_SHORTCUTS.deleteColumn },
    ],
  },
  {
    title: "Markdown shortcuts (type them)",
    rows: [
      { label: "Heading 2 / 3", keys: "## / ###", markdown: true },
      { label: "Bold, italic", keys: "**bold** _italic_", markdown: true },
      { label: "Highlight, underline", keys: "==text== ++text++", markdown: true },
      { label: "Strikethrough, code", keys: "~~text~~ `code`", markdown: true },
      { label: "Bulleted / numbered list", keys: "- / 1.", markdown: true },
      { label: "Checklist", keys: "[ ]", markdown: true },
      { label: "Quote, divider, code block", keys: "> / --- / ```", markdown: true },
    ],
  },
];

/** Keyboard and Markdown shortcuts, shown from the toolbar's help button. */
export function ShortcutHelp() {
  const apple = useIsApple();
  return (
    <div className="flex max-h-[min(560px,70vh)] w-[360px] flex-col overflow-y-auto">
      <div className="border-b border-line px-3 py-2">
        <p className="text-title">Keyboard shortcuts</p>
        <p className="text-caption text-fg-3">Type / anywhere to add a block.</p>
      </div>
      {GROUPS.map((group) => (
        <section key={group.title} className="border-b border-line px-3 py-2 last:border-b-0">
          <h3 className="mb-1 eyebrow">{group.title}</h3>
          <dl className="flex flex-col gap-0.5">
            {group.rows.map((row) => (
              <div key={row.label} className="flex items-center gap-3 text-body-sm">
                <dt className="min-w-0 flex-1 text-fg-2">{row.label}</dt>
                <dd>
                  <kbd className="border border-line bg-subtle px-1 font-mono text-mono-sm whitespace-nowrap text-fg">
                    {row.markdown ? row.keys : formatShortcut(row.keys, apple)}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
