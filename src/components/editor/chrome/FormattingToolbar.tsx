"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { useState } from "react";
import { Icon } from "@/components/icons/Icon";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/overlays";
import { getBlock } from "../blocks";
import { useEditorData, type EditorFigure } from "../EditorDataContext";
import { FigurePicker } from "../nodes/FigurePicker";
import { QuotePicker } from "./QuotePicker";
import { highlightQuote, insertHighlightQuote, quotePickerUnavailable } from "./quotes";
import { SHORTCUTS, useIsApple, withShortcut } from "./shortcuts";
import { ShortcutHelp } from "./ShortcutHelp";
import { selectionTableHasHeader, TableMenuItems } from "./TableControls";
import { compactTextClass, Glyph, toolClass, ToolButton, ToolSeparator } from "./ToolButton";

const STYLES = [
  { value: "paragraph", label: "Paragraph" },
  { value: "heading2", label: "Heading 2" },
  { value: "heading3", label: "Heading 3" },
] as const;

const COMMENTS_LATER = "Comments arrive in a later milestone";

/** A block's key shortcut, from the catalog (so the tooltips match the keys and the `/` menu). */
const blockKey = (id: string) => getBlock(id)?.shortcut;

function toolbarState(editor: Editor) {
  return {
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo(),
    style: editor.isActive("heading", { level: 2 })
      ? "heading2"
      : editor.isActive("heading", { level: 3 })
        ? "heading3"
        : "paragraph",
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    underline: editor.isActive("underline"),
    strike: editor.isActive("strike"),
    code: editor.isActive("code"),
    highlight: editor.isActive("highlight"),
    link: editor.isActive("link"),
    bulletList: editor.isActive("bulletList"),
    orderedList: editor.isActive("orderedList"),
    taskList: editor.isActive("taskList"),
    blockquote: editor.isActive("blockquote"),
    table: editor.isActive("table"),
    codeBlock: editor.isActive("codeBlock"),
    finding: editor.isActive("finding"),
  };
}

/**
 * Formatting toolbar (design 52:1228). One tab stop with arrow-key navigation (Radix Toolbar).
 * In Preview and Markdown view only the view toggle and help stay enabled.
 */
export function FormattingToolbar({
  editor,
  mode,
  onLink,
  onToggleMarkdown,
}: {
  editor: Editor;
  mode: "edit" | "preview" | "markdown";
  onLink: () => void;
  onToggleMarkdown: () => void;
}) {
  const data = useEditorData();
  const state = useEditorState({ editor, selector: ({ editor }) => toolbarState(editor) });
  const off = mode !== "edit";
  const block = (id: string) => () => getBlock(id)?.run(editor, data);

  return (
    <Toolbar.Root
      aria-label="Formatting"
      className="flex h-[39px] shrink-0 items-center gap-0.5 border-b border-line bg-surface px-3"
    >
      {/* The formatting tools scroll (only if the window is very narrow); the view toggle and
          help stay pinned on the right. Labels turn icon-only on narrower windows (see `compact`),
          so everything fits from 1024px up. */}
      <div className="flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-0.5 overflow-x-auto">
        <ToolButton
          icon="undo"
          label="Undo"
          shortcut={SHORTCUTS.undo}
          disabled={off || !state.canUndo}
          onClick={() => editor.chain().focus().undo().run()}
        />
        <ToolButton
          icon="redo"
          label="Redo"
          shortcut={SHORTCUTS.redo}
          disabled={off || !state.canRedo}
          onClick={() => editor.chain().focus().redo().run()}
        />
        <ToolSeparator />
        <StyleMenu editor={editor} value={state.style} disabled={off || state.codeBlock} />
        <ToolSeparator />
        <ToolButton
          glyph={<Glyph style="bold">B</Glyph>}
          label="Bold"
          shortcut={SHORTCUTS.bold}
          active={state.bold}
          disabled={off}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <ToolButton
          glyph={<Glyph style="italic">I</Glyph>}
          label="Italic"
          shortcut={SHORTCUTS.italic}
          active={state.italic}
          disabled={off}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <ToolButton
          glyph={<Glyph style="underline">U</Glyph>}
          label="Underline"
          shortcut={SHORTCUTS.underline}
          active={state.underline}
          disabled={off}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        />
        <ToolButton
          glyph={<Glyph style="strike">S</Glyph>}
          label="Strikethrough"
          shortcut={SHORTCUTS.strike}
          active={state.strike}
          disabled={off}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        />
        <ToolButton
          icon="code"
          label="Inline code"
          shortcut={SHORTCUTS.code}
          active={state.code}
          disabled={off}
          onClick={() => editor.chain().focus().toggleCode().run()}
        />
        <ToolButton
          icon="highlighter"
          label="Highlight"
          shortcut={SHORTCUTS.highlight}
          active={state.highlight}
          disabled={off}
          onClick={() => editor.chain().focus().toggleHighlight().run()}
        />
        <ToolSeparator />
        <ToolButton
          icon="link"
          text="Link"
          compact="wider"
          label="Link"
          shortcut={SHORTCUTS.link}
          active={state.link}
          disabled={off || state.codeBlock}
          onClick={onLink}
        />
        <ToolSeparator />
        <ToolButton
          icon="list"
          label="Bulleted list"
          shortcut={blockKey("bulletList")}
          active={state.bulletList}
          disabled={off}
          onClick={block("bulletList")}
        />
        <ToolButton
          icon="list-ordered"
          label="Numbered list"
          shortcut={blockKey("orderedList")}
          active={state.orderedList}
          disabled={off}
          onClick={block("orderedList")}
        />
        <ToolButton
          icon="task"
          label="Checklist"
          shortcut={blockKey("taskList")}
          active={state.taskList}
          disabled={off}
          onClick={block("taskList")}
        />
        <ToolSeparator />
        <ToolButton
          icon="quote"
          text="Quote"
          compact="wide"
          label="Quote"
          shortcut={blockKey("blockquote")}
          active={state.blockquote}
          disabled={off}
          onClick={block("blockquote")}
        />
        {state.table && !off ? (
          <TableTool editor={editor} />
        ) : (
          <ToolButton
            icon="table"
            text="Table"
            compact="wide"
            label="Table"
            shortcut={blockKey("table")}
            disabled={off}
            onClick={block("table")}
          />
        )}
        <ImageTool editor={editor} disabled={off} />
        <ToolButton
          icon="divider"
          label="Divider"
          typed={getBlock("divider")?.typed}
          disabled={off}
          onClick={block("divider")}
        />
        <ToolButton
          icon="code-block"
          label="Code block"
          shortcut={blockKey("codeBlock")}
          active={state.codeBlock}
          disabled={off}
          onClick={block("codeBlock")}
        />
        <ToolSeparator />
        <ToolButton
          icon="footnote"
          text="Footnote"
          compact="wide"
          label="Footnote"
          shortcut={blockKey("footnote")}
          disabled={off}
          onClick={block("footnote")}
        />
        <ToolButton
          icon="flask"
          text="Finding"
          compact="wide"
          label="Finding"
          shortcut={blockKey("finding")}
          active={state.finding}
          disabled={off}
          onClick={block("finding")}
        />
        <QuoteTool editor={editor} disabled={off} />
        <ToolButton
          icon="file"
          text="Cite page"
          compact="wide"
          label="Cite page"
          shortcut={blockKey("pageChip")}
          disabled={off}
          onClick={block("pageChip")}
        />
        <ToolButton icon="message" text="Comment" compact="wider" label="Comment" unavailable={COMMENTS_LATER} />
      </div>
      <div className="w-4 shrink-0" />
      <ToolButton
        icon="markdown"
        text="Markdown view"
        compact="pinned"
        label="Markdown view"
        active={mode === "markdown"}
        disabled={mode === "preview"}
        onClick={onToggleMarkdown}
      />
      <Popover>
        <PopoverTrigger asChild>
          <Toolbar.Button
            type="button"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            className={toolClass()}
          >
            <Icon name="help" size={16} />
          </Toolbar.Button>
        </PopoverTrigger>
        <PopoverContent aria-label="Keyboard shortcuts" align="end" className="p-0">
          <ShortcutHelp />
        </PopoverContent>
      </Popover>
    </Toolbar.Root>
  );
}

/** Paragraph / Heading 2 / Heading 3 (secondary button, 118px). */
function StyleMenu({ editor, value, disabled }: { editor: Editor; value: string; disabled: boolean }) {
  const data = useEditorData();
  const label = STYLES.find((s) => s.value === value)?.label ?? "Paragraph";
  return (
    <Menu>
      <MenuTrigger asChild disabled={disabled}>
        <Toolbar.Button
          type="button"
          aria-label={`Text style: ${label}`}
          title="Text style"
          className="inline-flex h-7 w-[118px] shrink-0 items-center gap-1.5 border border-line-strong bg-surface px-2.5 text-label text-fg outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sel-line enabled:hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-45 data-[state=open]:border-neutral-strong"
        >
          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
          <Icon name="chevron-down" size={12} />
        </Toolbar.Button>
      </MenuTrigger>
      <MenuContent
        className="w-[180px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <div className="py-1">
          <MenuRadioGroup value={value} onValueChange={(id) => getBlock(id)?.run(editor, data)}>
            {STYLES.map((style) => (
              <MenuRadioItem key={style.value} value={style.value} title={style.label} />
            ))}
          </MenuRadioGroup>
        </div>
      </MenuContent>
    </Menu>
  );
}

/** Image: upload a new figure or pick one of the paper's figures, then insert it. */
function ImageTool({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const apple = useIsApple();
  const [open, setOpen] = useState(false);
  const insert = (figure: EditorFigure) => {
    editor
      .chain()
      .focus()
      .insertFigure({ figureId: figure.id, caption: figure.caption ?? "", page: figure.sourcePage ?? null })
      .run();
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Toolbar.Button
          type="button"
          disabled={disabled}
          title={withShortcut("Image: upload one or pick one of this paper’s figures", blockKey("image"), apple)}
          className={toolClass(open)}
        >
          <Icon name="image" size={16} />
          <span className={compactTextClass("wide")}>Image</span>
        </Toolbar.Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Insert an image"
        className="w-[460px] p-3"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <p className="mb-2.5 text-title">Insert an image</p>
        <FigurePicker onPick={insert} />
      </PopoverContent>
    </Popover>
  );
}

/** Quote from paper: pick one of the saved highlights and insert it as a quote. */
function QuoteTool({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const data = useEditorData();
  const apple = useIsApple();
  const [open, setOpen] = useState(false);
  const unavailable = quotePickerUnavailable(data);
  if (unavailable) {
    return (
      <ToolButton
        icon="cite"
        text="Quote from paper"
        compact="wide"
        label="Quote from paper"
        unavailable={unavailable}
      />
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Toolbar.Button
          type="button"
          disabled={disabled}
          title={withShortcut("Quote from paper: insert one of your saved highlights", blockKey("paperQuote"), apple)}
          className={toolClass(open)}
        >
          <Icon name="cite" size={16} />
          <span className={compactTextClass("wide")}>Quote from paper</span>
        </Toolbar.Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Quote from paper"
        className="w-[400px] p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!editor.isDestroyed && editor.isEditable) editor.commands.focus();
        }}
      >
        <QuotePicker
          onPick={(highlight) => {
            setOpen(false);
            insertHighlightQuote(editor, highlightQuote(highlight));
          }}
          onOpenPdf={() => {
            setOpen(false);
            data.openPdf();
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * In a table, the Table tool opens the table's actions (add / delete rows and columns, header
 * row, delete table): the keyboard route to them, one Tab stop away from the document.
 */
function TableTool({ editor }: { editor: Editor }) {
  const header = useEditorState({ editor, selector: ({ editor }) => selectionTableHasHeader(editor.state) });
  return (
    <Menu>
      <MenuTrigger asChild>
        <Toolbar.Button
          type="button"
          aria-label="Table options"
          title="Table options: add or delete rows and columns"
          onMouseDown={(event) => event.preventDefault()}
          className={toolClass(true, "data-[state=open]:border-neutral-strong")}
        >
          <Icon name="table" size={16} />
          <span className={compactTextClass("wide")}>Table</span>
          <Icon name="chevron-down" size={12} />
        </Toolbar.Button>
      </MenuTrigger>
      <MenuContent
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
