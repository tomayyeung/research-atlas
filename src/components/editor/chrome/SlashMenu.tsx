"use client";

import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { ReactRenderer } from "@tiptap/react";
import { Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { forwardRef, useEffect, useId, useImperativeHandle, useState } from "react";
import { availableBlocks, filterBlocks, type BlockAction } from "../blocks";
import { activeIndex, BlockMenuList, nextEnabled } from "./BlockMenuList";
import { chromeData } from "./chromeStorage";

type SlashMenuHandle = { onKeyDown: (event: KeyboardEvent) => boolean };
type SlashMenuProps = SuggestionProps<BlockAction, BlockAction>;

/** The `/` menu popup: the filtered block catalog with arrow-key / Enter selection. */
const SlashMenu = forwardRef<SlashMenuHandle, SlashMenuProps>(function SlashMenu(
  { items, command, query, editor },
  ref,
) {
  const [picked, setPicked] = useState({ query, index: -1 });
  const active = activeIndex(items, picked, query);
  const setActive = (index: number) => setPicked({ query, index });
  const listId = useId();
  const activeItem = items[active];

  // Focus stays in the document while the menu is open, so the document points at the list and
  // its active option (aria-activedescendant); the live region below repeats it for screen
  // readers that ignore activedescendant on a contenteditable.
  useEffect(() => {
    const dom = editor.view.dom;
    dom.setAttribute("aria-autocomplete", "list");
    dom.setAttribute("aria-haspopup", "listbox");
    return () => {
      for (const name of ["aria-autocomplete", "aria-haspopup", "aria-controls", "aria-activedescendant"]) {
        dom.removeAttribute(name);
      }
    };
  }, [editor]);
  useEffect(() => {
    const dom = editor.view.dom;
    if (items.length) dom.setAttribute("aria-controls", listId);
    else dom.removeAttribute("aria-controls");
    if (items.length && active >= 0) dom.setAttribute("aria-activedescendant", `${listId}-${active}`);
    else dom.removeAttribute("aria-activedescendant");
  }, [editor, items.length, active, listId]);

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (items.length) setActive(nextEnabled(items, active, event.key === "ArrowDown" ? 1 : -1));
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const item = items[active];
        if (!item) return false;
        if (!item.disabledReason) command(item);
        return true;
      }
      return false;
    },
  }));

  return (
    <div className="w-[320px] border border-line-strong bg-surface shadow-popover">
      <p className="border-b border-line px-3 py-1.5 text-caption text-fg-3">
        {query ? `Blocks matching “${query}”` : "Add a block · type to filter"}
      </p>
      <BlockMenuList id={listId} items={items} active={active} onActiveChange={setActive} onChoose={command} />
      <p role="status" aria-live="polite" className="sr-only">
        {activeItem ? `${activeItem.title}: ${activeItem.description}` : "No matching blocks"}
      </p>
    </div>
  );
});

const slashKey = new PluginKey("slashCommands");

/**
 * Whether the `/` menu should stay open for this query. Spaces are allowed ("/heading 2",
 * "/quote from paper"), but a space right after the slash, two spaces in a row, or a space in a
 * query nothing matches mean the user is just writing, so the menu closes.
 */
export function keepSlashMenuOpen(query: string): boolean {
  if (query.startsWith(" ") || query.includes("  ")) return false;
  return !query.includes(" ") || filterBlocks(query).length > 0;
}

function inCode(editor: Editor, range: Range): boolean {
  const $from = editor.state.doc.resolve(range.from);
  if ($from.parent.type.spec.code) return true;
  return $from.marks().some((mark) => mark.type.name === "code");
}

/**
 * `/` at the start of a line or after a space opens the block menu (filter by typing, ↑/↓,
 * Enter, Esc). Choosing a block removes the "/query" text and runs the block's action there.
 */
export const SlashCommands = Extension.create({
  name: "slashCommands",
  // Before the editor's own Enter / arrow-key handling while the menu is open.
  priority: 200,

  addProseMirrorPlugins() {
    return [
      Suggestion<BlockAction, BlockAction>({
        editor: this.editor,
        pluginKey: slashKey,
        char: "/",
        allowSpaces: true,
        allow: ({ editor, state, range }) =>
          !inCode(editor, range) && keepSlashMenuOpen(state.doc.textBetween(range.from + 1, range.to, "\0", "\0")),
        items: ({ query, editor }) => filterBlocks(query, availableBlocks(chromeData(editor))),
        command: ({ editor, range, props: block }) => {
          const data = chromeData(editor);
          if (!data || availableBlocks(data, [block])[0]?.disabledReason) return;
          editor.chain().focus().deleteRange(range).run();
          block.run(editor, data);
        },
        render: () => {
          let renderer: ReactRenderer<SlashMenuHandle, SlashMenuProps> | null = null;
          let unmount: (() => void) | null = null;
          return {
            onStart: (props) => {
              renderer = new ReactRenderer(SlashMenu, { props, editor: props.editor, className: "z-40" });
              unmount = props.mount(renderer.element as HTMLElement);
            },
            onUpdate: (props) => renderer?.updateProps(props),
            onKeyDown: ({ event }: SuggestionKeyDownProps) => renderer?.ref?.onKeyDown(event) ?? false,
            onExit: () => {
              unmount?.();
              renderer?.destroy();
              renderer = null;
              unmount = null;
            },
          };
        },
      }),
    ];
  },
});
