"use client";

import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEffect, useState, type DragEvent, type KeyboardEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { inputClass } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { availableBlocks, filterBlocks, type BlockAction } from "../blocks";
import { useEditorData } from "../EditorDataContext";
import { activeIndex, BlockMenuList, nextEnabled } from "./BlockMenuList";

type Target = { pos: number; top: number; left: number };

/** Handle width (+ and grip, 14px each) and the clear space kept between it and the text. */
const HANDLE_WIDTH = 28;
const HANDLE_GAP = 4;

/** The top-level block at viewport height `y` (with half the 12px block gap on each side). */
function blockAtY(view: EditorView, y: number): { pos: number; dom: HTMLElement } | null {
  let found: { pos: number; dom: HTMLElement } | null = null;
  view.state.doc.forEach((_node, offset) => {
    if (found) return;
    const dom = view.nodeDOM(offset);
    if (!(dom instanceof HTMLElement)) return;
    const rect = dom.getBoundingClientRect();
    if (y >= rect.top - 6 && y <= rect.bottom + 6) found = { pos: offset, dom };
  });
  return found;
}

/**
 * Start dragging the block at `pos` the way ProseMirror drags a selected node: select it, put it
 * on the drag data and mark it as moving, so dropping it in the document moves it there.
 */
function startBlockDrag(view: EditorView, pos: number, transfer: DataTransfer): boolean {
  if (!view.state.doc.nodeAt(pos)) return false;
  const selection = NodeSelection.create(view.state.doc, pos);
  view.dispatch(view.state.tr.setSelection(selection));
  const slice = selection.content();
  const { dom, text } = view.serializeForClipboard(slice);
  transfer.clearData();
  transfer.setData("text/html", dom.innerHTML);
  transfer.setData("text/plain", text);
  transfer.effectAllowed = "copyMove";
  const blockDom = view.nodeDOM(pos);
  if (blockDom instanceof HTMLElement) transfer.setDragImage(blockDom, 0, 0);
  view.dragging = { slice, move: true };
  return true;
}

/** Vertical offset that centres the 14px handle on the block's first line. */
function firstLineOffset(dom: HTMLElement): number {
  const style = getComputedStyle(dom);
  const lineHeight = Number.parseFloat(style.lineHeight) || 22;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  return paddingTop + Math.max(0, (lineHeight - 14) / 2);
}

/**
 * Block handle (design 68:1461), shown in the sheet's left gutter beside the block under the
 * pointer: "+" opens the block catalog and adds the block below (or in this block if it is an
 * empty paragraph); the grip drags the block (ProseMirror moves the node selection on drop) or,
 * clicked, selects it. Keyboard users have the `/` menu and shortcuts instead.
 */
export function BlockHandle({ editor, sheet }: { editor: Editor; sheet: HTMLElement | null }) {
  const data = useEditorData();
  const [hover, setHover] = useState<Target | null>(null);
  const [menu, setMenu] = useState<Target | null>(null);
  const [dragging, setDragging] = useState(false);
  const shown = menu ?? (dragging ? null : hover);

  useEffect(() => {
    if (!sheet) return;
    let frame = 0;
    let pointerY = 0;
    const locate = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      const block = blockAtY(editor.view, pointerY);
      if (!block) return setHover(null);
      const sheetRect = sheet.getBoundingClientRect();
      const top = block.dom.getBoundingClientRect().top - sheetRect.top + firstLineOffset(block.dom);
      // Sit wholly in the gutter: the handle ends HANDLE_GAP px before the text column starts,
      // so a click at the start of a line always reaches the text (never the grip).
      const content = editor.view.dom;
      const contentLeft =
        content.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(content).paddingLeft || "0");
      const left = Math.max(0, contentLeft - (sheetRect.left + sheet.clientLeft) - HANDLE_GAP - HANDLE_WIDTH);
      setHover((prev) =>
        prev?.pos === block.pos && prev.top === top && prev.left === left ? prev : { pos: block.pos, top, left },
      );
    };
    const onMove = (event: MouseEvent) => {
      pointerY = event.clientY;
      frame ||= requestAnimationFrame(locate);
    };
    const hide = () => setHover(null);
    const onUpdate = () => setHover(null);
    sheet.addEventListener("mousemove", onMove);
    sheet.addEventListener("mouseleave", hide);
    editor.view.dom.addEventListener("keydown", hide);
    editor.on("update", onUpdate);
    return () => {
      cancelAnimationFrame(frame);
      sheet.removeEventListener("mousemove", onMove);
      sheet.removeEventListener("mouseleave", hide);
      editor.view.dom.removeEventListener("keydown", hide);
      editor.off("update", onUpdate);
    };
  }, [editor, sheet]);

  if (!shown) return null;

  const selectBlock = () => {
    if (editor.state.doc.nodeAt(shown.pos)) editor.chain().focus().setNodeSelection(shown.pos).run();
  };

  const startDrag = (event: DragEvent) => {
    if (startBlockDrag(editor.view, shown.pos, event.dataTransfer)) setDragging(true);
  };

  const choose = (block: BlockAction) => {
    const target = menu;
    setMenu(null);
    const node = target ? editor.state.doc.nodeAt(target.pos) : null;
    if (!target || !node) return;
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        if (node.type.name === "paragraph" && node.content.size === 0) {
          tr.setSelection(TextSelection.create(tr.doc, target.pos + 1));
        } else {
          const after = target.pos + node.nodeSize;
          tr.insert(after, tr.doc.type.schema.nodes.paragraph!.create());
          tr.setSelection(TextSelection.create(tr.doc, after + 1));
        }
        return true;
      })
      .run();
    block.run(editor, data);
  };

  return (
    <div
      className="absolute z-10 flex items-center text-fg-3"
      style={{ top: shown.top - 2, left: shown.left }}
      contentEditable={false}
    >
      <Popover open={menu !== null} onOpenChange={(open) => setMenu(open ? shown : null)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Add a block"
            title="Add a block below"
            className="flex h-[18px] w-[14px] items-center justify-center hover:bg-selected hover:text-fg data-[state=open]:bg-selected data-[state=open]:text-fg"
          >
            <Icon name="plus" size={14} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Add a block"
          side="bottom"
          align="start"
          className="w-[320px]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editor.commands.focus();
          }}
        >
          <BlockPicker onChoose={choose} />
        </PopoverContent>
      </Popover>
      <button
        type="button"
        tabIndex={-1}
        draggable
        aria-label="Move or select this block"
        title="Drag to move · click to select"
        onClick={selectBlock}
        onDragStart={startDrag}
        onDragEnd={() => {
          setDragging(false);
          setHover(null);
        }}
        className="flex h-[18px] w-[14px] cursor-grab items-center justify-center hover:bg-selected hover:text-fg active:cursor-grabbing"
      >
        <Icon name="grip" size={14} />
      </button>
    </div>
  );
}

/** Filter field + block list, for the handle's "+". */
function BlockPicker({ onChoose }: { onChoose: (block: BlockAction) => void }) {
  const data = useEditorData();
  const [query, setQuery] = useState("");
  const items = filterBlocks(query, availableBlocks(data));
  const [picked, setPicked] = useState({ query, index: -1 });
  const active = activeIndex(items, picked, query);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length) setPicked({ query, index: nextEnabled(items, active, event.key === "ArrowDown" ? 1 : -1) });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[active];
      if (item && !item.disabledReason) onChoose(item);
    }
  };

  return (
    <div className="flex flex-col">
      <div className="border-b border-line p-2">
        <input
          autoFocus
          aria-label="Filter blocks"
          placeholder="Filter blocks…"
          className={inputClass}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <BlockMenuList
        items={items}
        active={active}
        onActiveChange={(index) => setPicked({ query, index })}
        onChoose={onChoose}
      />
    </div>
  );
}
