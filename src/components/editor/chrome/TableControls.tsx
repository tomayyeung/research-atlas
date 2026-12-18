"use client";

import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlays";
import { formatShortcut } from "../blocks";
import { TABLE_SHORTCUTS } from "../extensions/blockKeys";
import { useIsApple } from "./shortcuts";

type Box = { left: number; top: number; width: number; height: number };
type Target = { pos: number; box: Box; hasSelection: boolean };

/** Position of the table that holds the selection, if any. */
function selectionTable(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === "table") return $from.before(depth);
  }
  return null;
}

function tablePosOfDom(editor: Editor, dom: Element): number | null {
  let found: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node.type.name === "table") {
      if (editor.view.nodeDOM(pos) === dom) found = pos;
      return false;
    }
    return true;
  });
  return found;
}

/** Put the caret in the cell at (row, col) of the table at `tablePos`. */
function selectCell(editor: Editor, tablePos: number, row: (map: TableMap) => number, col: (map: TableMap) => number) {
  return editor
    .chain()
    .focus()
    .command(({ tr }) => {
      const table = tr.doc.nodeAt(tablePos);
      if (table?.type.name !== "table") return false;
      const map = TableMap.get(table);
      const cellPos = tablePos + 1 + map.map[row(map) * map.width + col(map)]!;
      tr.setSelection(TextSelection.near(tr.doc.resolve(cellPos + 1)));
      return true;
    });
}

const hasHeaderRow = (table: PMNode | null | undefined) => {
  const first = table?.firstChild;
  return Boolean(first && first.childCount > 0 && first.content.content.every((c) => c.type.name === "tableHeader"));
};

const bar =
  "absolute z-10 flex items-center justify-center border border-line bg-subtle text-fg-3 opacity-60 transition-opacity hover:border-line-strong hover:bg-selected hover:text-fg hover:opacity-100 focus-visible:opacity-100";

/**
 * Table affordances: "+" bars along the right and bottom edges add a column / row at the end, and
 * a table menu (while the caret is in the table) adds or deletes rows and columns, toggles the
 * header row and deletes the table. Shown for the table under the pointer or holding the caret.
 */
export function TableControls({ editor, sheet }: { editor: Editor; sheet: HTMLElement | null }) {
  const [target, setTarget] = useState<Target | null>(null);

  useEffect(() => {
    if (!sheet) return;
    let frame = 0;
    let pointerTable: Element | null = null;

    const measure = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      const selected = selectionTable(editor.state);
      const pos = (pointerTable && tablePosOfDom(editor, pointerTable)) ?? selected;
      const dom = pos === null ? null : editor.view.nodeDOM(pos);
      if (pos === null || !(dom instanceof HTMLElement)) return setTarget(null);
      const table = dom.querySelector("table") ?? dom;
      const r = table.getBoundingClientRect();
      const s = sheet.getBoundingClientRect();
      const box = { left: r.left - s.left, top: r.top - s.top, width: r.width, height: r.height };
      setTarget((prev) =>
        prev &&
        prev.pos === pos &&
        prev.hasSelection === (pos === selected) &&
        JSON.stringify(prev.box) === JSON.stringify(box)
          ? prev
          : { pos, box, hasSelection: pos === selected },
      );
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(measure);
    };
    const onMove = (event: MouseEvent) => {
      const el = event.target instanceof Element ? event.target : null;
      if (el?.closest("[data-table-controls]")) return;
      const wrapper = el?.closest(".tableWrapper") ?? null;
      if (wrapper !== pointerTable) {
        pointerTable = wrapper;
        schedule();
      }
    };
    const onLeave = () => {
      pointerTable = null;
      schedule();
    };

    sheet.addEventListener("mousemove", onMove);
    sheet.addEventListener("mouseleave", onLeave);
    editor.on("transaction", schedule);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      sheet.removeEventListener("mousemove", onMove);
      sheet.removeEventListener("mouseleave", onLeave);
      editor.off("transaction", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [editor, sheet]);

  if (!target) return null;
  const { pos, box } = target;
  const right = box.left + box.width + 4;

  const addColumn = () =>
    selectCell(
      editor,
      pos,
      () => 0,
      (m) => m.width - 1,
    )
      .addColumnAfter()
      .run();
  const addRow = () =>
    selectCell(
      editor,
      pos,
      (m) => m.height - 1,
      () => 0,
    )
      .addRowAfter()
      .run();

  return (
    <div data-table-controls="" contentEditable={false}>
      {target.hasSelection && (
        <TableMenu editor={editor} header={hasHeaderRow(editor.state.doc.nodeAt(pos))} left={right} top={box.top} />
      )}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Add a column"
        title="Add a column"
        onMouseDown={(event) => event.preventDefault()}
        onClick={addColumn}
        className={`${bar} w-3`}
        style={{
          left: right,
          top: box.top + (target.hasSelection ? 24 : 0),
          height: box.height - (target.hasSelection ? 24 : 0),
        }}
      >
        <Icon name="plus" size={11} />
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Add a row"
        title="Add a row"
        onMouseDown={(event) => event.preventDefault()}
        onClick={addRow}
        className={`${bar} h-3`}
        style={{ left: box.left, top: box.top + box.height + 4, width: box.width }}
      >
        <Icon name="plus" size={11} />
      </button>
    </div>
  );
}

function TableMenu({ editor, header, left, top }: { editor: Editor; header: boolean; left: number; top: number }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label="Table options"
          title="Table options"
          onMouseDown={(event) => event.preventDefault()}
          className="absolute z-10 flex size-5 -translate-x-1 items-center justify-center border border-line-strong bg-surface text-fg-2 hover:bg-subtle hover:text-fg data-[state=open]:bg-selected"
          style={{ left, top }}
        >
          <Icon name="more" size={14} />
        </button>
      </MenuTrigger>
      <MenuContent
        align="start"
        side="right"
        aria-label="Table options"
        className="w-[240px] py-1"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <TableMenuItems editor={editor} header={header} />
      </MenuContent>
    </Menu>
  );
}

/** Whether the table holding the selection has a header row. */
export function selectionTableHasHeader(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === "table") return hasHeaderRow(node);
  }
  return false;
}

/**
 * The table actions, for the table's own "Table options" menu and the toolbar's Table menu (the
 * keyboard route: the toolbar is one Tab stop away from the document).
 */
export function TableMenuItems({ editor, header }: { editor: Editor; header: boolean }) {
  const apple = useIsApple();
  const run = (command: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () =>
    command(editor.chain().focus()).run();
  const keys = (shortcut: string) => (
    <span className="font-mono text-mono-sm text-fg-3">{formatShortcut(shortcut, apple)}</span>
  );
  return (
    <>
      <MenuItem
        title="Add row above"
        description={keys(TABLE_SHORTCUTS.rowAbove)}
        onSelect={run((c) => c.addRowBefore())}
      />
      <MenuItem
        title="Add row below"
        description={keys(TABLE_SHORTCUTS.rowBelow)}
        onSelect={run((c) => c.addRowAfter())}
      />
      <MenuItem
        title="Add column left"
        description={keys(TABLE_SHORTCUTS.columnLeft)}
        onSelect={run((c) => c.addColumnBefore())}
      />
      <MenuItem
        title="Add column right"
        description={keys(TABLE_SHORTCUTS.columnRight)}
        onSelect={run((c) => c.addColumnAfter())}
      />
      <MenuSeparator />
      <MenuItem title="Delete row" description={keys(TABLE_SHORTCUTS.deleteRow)} onSelect={run((c) => c.deleteRow())} />
      <MenuItem
        title="Delete column"
        description={keys(TABLE_SHORTCUTS.deleteColumn)}
        onSelect={run((c) => c.deleteColumn())}
      />
      <MenuSeparator />
      <MenuCheckboxItem title="Header row" checked={header} onSelect={run((c) => c.toggleHeaderRow())} />
      <MenuSeparator />
      <MenuItem title="Delete table" className="[&_span]:text-error" onSelect={run((c) => c.deleteTable())} />
    </>
  );
}
