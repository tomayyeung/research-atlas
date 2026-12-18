"use client";

import { isTextSelection, type Editor } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu, type BubbleMenuProps } from "@tiptap/react/menus";
import { Toolbar } from "radix-ui";
import { useMemo, useState } from "react";
import { CitePageForm } from "./CitePageForm";
import { PagePrompt } from "./PagePrompt";
import { SHORTCUTS } from "./shortcuts";
import { Glyph, ToolButton, ToolSeparator } from "./ToolButton";

const COMMENTS_LATER = "Comments arrive in a later milestone";

/** Show for a real text selection (not a block, table cells or code) while the document or the bubble has focus. */
const shouldShow: NonNullable<BubbleMenuProps["shouldShow"]> = ({ editor, element, view, state, from, to }) => {
  if (!editor.isEditable || from === to) return false;
  if (!view.hasFocus() && !element.contains(document.activeElement)) return false;
  const { selection } = state;
  if (!isTextSelection(selection) || selection instanceof CellSelection) return false;
  if (editor.isActive("codeBlock")) return false;
  return state.doc.textBetween(from, to, " ").trim() !== "";
};

/**
 * Selection bubble (design 68:1406): bold, italic, link, highlight | Comment (M5), Cite page.
 * Cite page swaps the buttons for a page field and inserts a page chip after the selection.
 */
export function SelectionBubble({
  editor,
  scrollTarget,
  onLink,
}: {
  editor: Editor;
  scrollTarget: HTMLElement | null;
  onLink: () => void;
}) {
  const [citing, setCiting] = useState(false);
  const marks = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      link: editor.isActive("link"),
      highlight: editor.isActive("highlight"),
    }),
  });
  const options = useMemo(
    () => ({
      placement: "top" as const,
      offset: 8,
      flip: true,
      shift: { padding: 8 },
      scrollTarget: scrollTarget ?? undefined,
      onHide: () => setCiting(false),
    }),
    [scrollTarget],
  );

  return (
    <>
      <PagePrompt editor={editor} />
      <BubbleMenu editor={editor} shouldShow={shouldShow} options={options} className="z-30">
        {citing ? (
          <CitePageForm
            onCancel={() => {
              setCiting(false);
              editor.commands.focus();
            }}
            onCite={(page) => {
              setCiting(false);
              editor.chain().focus().insertPageChip(page).run();
            }}
          />
        ) : (
          <Toolbar.Root
            aria-label="Selected text"
            className="flex items-center gap-0.5 border border-line-strong bg-surface px-1 py-[3px] shadow-[0_4px_12px_rgba(13,20,26,0.16)]"
          >
            <ToolButton
              glyph={<Glyph style="bold">B</Glyph>}
              label="Bold"
              shortcut={SHORTCUTS.bold}
              active={marks.bold}
              onClick={() => editor.chain().focus().toggleBold().run()}
            />
            <ToolButton
              glyph={<Glyph style="italic">I</Glyph>}
              label="Italic"
              shortcut={SHORTCUTS.italic}
              active={marks.italic}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            />
            <ToolButton icon="link" label="Link" shortcut={SHORTCUTS.link} active={marks.link} onClick={onLink} />
            <ToolButton
              icon="highlighter"
              label="Highlight"
              shortcut={SHORTCUTS.highlight}
              active={marks.highlight}
              onClick={() => editor.chain().focus().toggleHighlight().run()}
            />
            <ToolSeparator className="mx-[3px] h-[18px]" />
            <ToolButton icon="message" text="Comment" label="Comment" unavailable={COMMENTS_LATER} />
            <ToolButton
              icon="cite"
              text="Cite page"
              label="Cite page"
              title="Cite a page of the paper after the selection"
              onClick={() => setCiting(true)}
            />
          </Toolbar.Root>
        )}
      </BubbleMenu>
    </>
  );
}
