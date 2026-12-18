import { Extension, Mark, markInputRule, markPasteRule, mergeAttributes } from "@tiptap/core";
import { kitMark } from "./starterKit";

/**
 * Inline code. StarterKit's version excludes every other mark; the notes schema (and the
 * renderer) allow code to be linked, bolded or commented, so documents never lose a mark here.
 */
export const NotesCode = kitMark("code").extend({ excludes: "" });

/**
 * Anchor of a private comment (brief §6.6, M5). Comments can't be created yet, but existing
 * anchors must load, render and round-trip. `excludes: ""` lets comment ranges overlap.
 */
export const CommentMark = Mark.create({
  name: "comment",
  inclusive: false,
  excludes: "",

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-comment-id"),
        renderHTML: (attrs: { id?: string | null }) => ({ "data-comment-id": attrs.id }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-comment-id]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes({ class: "comment-anchor" }, HTMLAttributes), 0];
  },
});

const UNDERLINE_INPUT = /(?:^|\s)(\+\+(?!\s+\+\+)((?:[^+]+))\+\+(?!\s+\+\+))$/;
const UNDERLINE_PASTE = /(?:^|\s)(\+\+(?!\s+\+\+)((?:[^+]+))\+\+(?!\s+\+\+))/g;

/**
 * Shortcuts StarterKit doesn't provide: `++underline++` (matching the Markdown dialect; Highlight
 * already handles `==highlight==`) and Mod-Shift-X for strikethrough.
 */
export const NotesShortcuts = Extension.create({
  name: "notesShortcuts",

  addInputRules() {
    const underline = this.editor.schema.marks.underline;
    return underline ? [markInputRule({ find: UNDERLINE_INPUT, type: underline })] : [];
  },

  addPasteRules() {
    const underline = this.editor.schema.marks.underline;
    return underline ? [markPasteRule({ find: UNDERLINE_PASTE, type: underline })] : [];
  },

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
    };
  },
});
