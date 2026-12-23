import type { Editor } from "@tiptap/core";
import type { IconName } from "@/components/icons/Icon";
import type { EditorData } from "./EditorDataContext";
import { quotePickerUnavailable } from "./chrome/quotes";
import { ensureParagraphAfter, insertBlockAndContinue } from "./extensions/caret";

/**
 * The single catalog of blocks, used by the toolbar, the `/` menu and the block handle's "+".
 * `run` acts on the current selection (the slash menu deletes its "/query" text first).
 */
export type BlockAction = {
  id: string;
  title: string;
  /** One line, plain English, shown in the slash menu. */
  description: string;
  icon: IconName;
  /** Short text glyph menus may show instead of the icon (headings: "H2", "H3"). */
  glyph?: string;
  /** Extra words the slash-menu filter matches. */
  keywords: string[];
  /** Tiptap key notation ("Mod-Alt-2"); format for display with `formatShortcut`. */
  shortcut?: string;
  /** Markdown typed on an empty line that makes this block ("---"), shown when it has no `shortcut`. */
  typed?: string;
  /** When set the block can't be used yet; show it disabled with this text as the tooltip. */
  disabledReason?: string;
  /** Why the block can't be used with this paper's data right now, or null (see `availableBlocks`). */
  unavailable?: (ctx: EditorData) => string | null;
  run: (editor: Editor, ctx: EditorData) => void;
  isActive?: (editor: Editor) => boolean;
};

const COMMENTS_LATER = "Comments arrive in a later milestone";

export const BLOCKS: BlockAction[] = [
  {
    id: "paragraph",
    title: "Paragraph",
    description: "Plain text.",
    icon: "menu",
    glyph: "¶",
    keywords: ["text", "body", "normal", "p"],
    shortcut: "Mod-Alt-0",
    run: (editor) => editor.chain().focus().setParagraph().run(),
    isActive: (editor) => editor.isActive("paragraph"),
  },
  {
    id: "heading2",
    title: "Heading 2",
    description: "Starts a new section in the outline.",
    icon: "menu",
    glyph: "H2",
    keywords: ["section", "title", "h2", "##"],
    shortcut: "Mod-Alt-2",
    run: (editor) => editor.chain().focus().setHeading({ level: 2 }).run(),
    isActive: (editor) => editor.isActive("heading", { level: 2 }),
  },
  {
    id: "heading3",
    title: "Heading 3",
    description: "A smaller heading inside a section.",
    icon: "menu",
    glyph: "H3",
    keywords: ["subheading", "subtitle", "h3", "###"],
    shortcut: "Mod-Alt-3",
    run: (editor) => editor.chain().focus().setHeading({ level: 3 }).run(),
    isActive: (editor) => editor.isActive("heading", { level: 3 }),
  },
  {
    id: "bulletList",
    title: "Bulleted list",
    description: "A simple list with bullet points.",
    icon: "list",
    keywords: ["bullet", "unordered", "ul", "-"],
    shortcut: "Mod-Shift-8",
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
    isActive: (editor) => editor.isActive("bulletList"),
  },
  {
    id: "orderedList",
    title: "Numbered list",
    description: "A list numbered 1, 2, 3.",
    icon: "list-ordered",
    keywords: ["ordered", "numbers", "ol", "1."],
    shortcut: "Mod-Shift-7",
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
    isActive: (editor) => editor.isActive("orderedList"),
  },
  {
    id: "taskList",
    title: "Checklist",
    description: "Items you can tick off.",
    icon: "task",
    keywords: ["todo", "task", "checkbox", "[ ]"],
    shortcut: "Mod-Shift-9",
    run: (editor) => editor.chain().focus().toggleTaskList().run(),
    isActive: (editor) => editor.isActive("taskList"),
  },
  {
    id: "blockquote",
    title: "Quote",
    description: "Set text apart as a quotation.",
    icon: "quote",
    keywords: ["blockquote", "citation", ">"],
    shortcut: "Mod-Shift-B",
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
    isActive: (editor) => editor.isActive("blockquote"),
  },
  {
    id: "table",
    title: "Table",
    description: "A 3 × 3 table with a header row.",
    icon: "table",
    keywords: ["grid", "rows", "columns", "data"],
    shortcut: "Mod-Alt-G",
    run: (editor) =>
      editor
        .chain()
        .focus()
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        // The caret is in the first cell; keep a paragraph after the table so leaving it never
        // lands in the next section's heading.
        .command(({ tr }) => {
          const { $from } = tr.selection;
          for (let depth = $from.depth; depth > 0; depth--) {
            if ($from.node(depth).type.name === "table") {
              ensureParagraphAfter(tr, $from.after(depth));
              break;
            }
          }
          return true;
        })
        .run(),
    isActive: (editor) => editor.isActive("table"),
  },
  {
    id: "image",
    title: "Image",
    description: "Upload an image or pick one of this paper’s figures.",
    icon: "image",
    keywords: ["figure", "picture", "photo", "upload"],
    shortcut: "Mod-Alt-Y",
    run: (editor) => editor.chain().focus().insertFigure().run(),
    isActive: (editor) => editor.isActive("figure"),
  },
  {
    id: "divider",
    title: "Divider",
    description: "A horizontal line between parts of the notes.",
    icon: "divider",
    keywords: ["horizontal rule", "hr", "separator", "line", "---"],
    typed: "---",
    // Not setHorizontalRule: that moves the caret into whatever textblock follows (possibly the
    // next section's heading). Continue in a paragraph below the divider instead.
    run: (editor) =>
      editor
        .chain()
        .focus()
        .command(({ tr, state }) => insertBlockAndContinue(tr, state.schema.nodes.horizontalRule!.create()))
        .run(),
  },
  {
    id: "codeBlock",
    title: "Code block",
    description: "Code or other preformatted text.",
    icon: "code-block",
    keywords: ["code", "pre", "monospace", "snippet", "```"],
    shortcut: "Mod-Alt-C",
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
    isActive: (editor) => editor.isActive("codeBlock"),
  },
  {
    id: "footnote",
    title: "Footnote",
    description: "A numbered note, listed at the end of the notes.",
    icon: "footnote",
    keywords: ["note", "reference", "aside"],
    shortcut: "Mod-Alt-O",
    run: (editor) => editor.chain().focus().insertFootnote().run(),
  },
  {
    id: "finding",
    title: "Finding",
    description: "A key finding (F1, F2 …) that you can link figures to.",
    icon: "flask",
    keywords: ["key finding", "result", "conclusion"],
    shortcut: "Mod-Alt-F",
    run: (editor) => editor.chain().focus().insertFinding().run(),
    isActive: (editor) => editor.isActive("finding"),
  },
  {
    id: "pageChip",
    title: "Page citation",
    description: "Cite a page of the PDF, like “p. 4”.",
    icon: "file",
    keywords: ["cite page", "page", "reference", "p."],
    shortcut: "Mod-Alt-S",
    // Ask for the page first (the chrome's page prompt); the chip is only inserted on confirm.
    run: (editor) => {
      const prompt = editor.storage.chrome?.openPagePrompt;
      if (prompt) prompt();
      else editor.chain().focus().insertPageChip().run();
    },
  },
  {
    id: "paperQuote",
    title: "Quote from paper",
    description: "Quote a passage you highlighted in the PDF.",
    icon: "cite",
    keywords: ["highlight", "excerpt", "pdf"],
    shortcut: "Mod-Alt-Q",
    unavailable: (ctx) => quotePickerUnavailable(ctx),
    // Pick one of the saved highlights at the caret (the chrome's quote picker).
    run: (editor) => editor.storage.chrome?.openQuotePicker?.(),
    isActive: (editor) => editor.isActive("paperQuote"),
  },
  {
    id: "comment",
    title: "Comment",
    description: "A private note-to-self on the selected text.",
    icon: "message",
    keywords: ["annotate", "remark"],
    disabledReason: COMMENTS_LATER,
    run: () => {},
  },
];

/** The catalog with each block's availability for this paper filled in (`unavailable` → `disabledReason`). */
export function availableBlocks(ctx: EditorData | null, blocks: BlockAction[] = BLOCKS): BlockAction[] {
  if (!ctx) return blocks;
  return blocks.map((block) => {
    const reason = block.disabledReason ?? block.unavailable?.(ctx) ?? undefined;
    return reason === block.disabledReason ? block : { ...block, disabledReason: reason };
  });
}

export function getBlock(id: string): BlockAction | undefined {
  return BLOCKS.find((block) => block.id === id);
}

/** Blocks matching a slash-menu query (title, then keywords / description), in catalog order. */
export function filterBlocks(query: string, blocks: BlockAction[] = BLOCKS): BlockAction[] {
  const q = query.trim().toLowerCase();
  if (!q) return blocks;
  const starts = blocks.filter((b) => b.title.toLowerCase().startsWith(q));
  const rest = blocks.filter(
    (b) =>
      !starts.includes(b) && [b.title, b.description, ...b.keywords].some((text) => text.toLowerCase().includes(q)),
  );
  return [...starts, ...rest];
}

/** "Mod-Alt-2" → "⌘⌥2" on Apple platforms, "Ctrl+Alt+2" elsewhere. */
export function formatShortcut(shortcut: string, apple: boolean): string {
  const keys = shortcut.split("-").map((key) => {
    switch (key) {
      case "Mod":
        return apple ? "⌘" : "Ctrl";
      case "Alt":
        return apple ? "⌥" : "Alt";
      case "Shift":
        return apple ? "⇧" : "Shift";
      case "Ctrl":
        return apple ? "⌃" : "Ctrl";
      case "ArrowUp":
        return "↑";
      case "ArrowDown":
        return "↓";
      case "ArrowLeft":
        return "←";
      case "ArrowRight":
        return "→";
      case "Backspace":
        return apple ? "⌫" : "Backspace";
      default:
        return key.length === 1 ? key.toUpperCase() : key;
    }
  });
  return keys.join(apple ? "" : "+");
}
