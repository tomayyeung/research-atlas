import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { PaperQuoteView } from "../nodes/PaperQuoteView";
import { moveCaretBelow } from "./caret";
import { parsePage } from "./pageChip";

export type PaperQuoteInput = {
  text: string;
  page: number | null;
  section: string | null;
  highlightId?: string | null;
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    paperQuote: {
      /** Insert a saved highlight as a quote block (page chip + source section); the caret goes below it. */
      insertPaperQuote: (quote: PaperQuoteInput) => ReturnType;
    };
  }
}

/** A quote from the paper (a saved highlight): quoted text + page + section it came from. */
export const PaperQuote = Node.create({
  name: "paperQuote",
  group: "block",
  content: "inline*",
  defining: true,

  addAttributes() {
    return {
      highlightId: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-highlight-id") },
      page: { default: null, parseHTML: (el: HTMLElement) => parsePage(el.getAttribute("data-page")) },
      section: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-section") },
    };
  },

  parseHTML() {
    // Before the plain blockquote rule (priority 50).
    return [{ tag: "blockquote[data-type=paper-quote]", priority: 60 }];
  },

  renderHTML({ node }) {
    const { highlightId, page, section } = node.attrs;
    return [
      "blockquote",
      mergeAttributes({
        "data-type": "paper-quote",
        ...(highlightId ? { "data-highlight-id": highlightId } : {}),
        ...(page ? { "data-page": page } : {}),
        ...(section ? { "data-section": section } : {}),
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(PaperQuoteView);
  },

  addCommands() {
    return {
      insertPaperQuote:
        ({ text, page, section, highlightId = null }) =>
        ({ chain }) =>
          chain()
            .insertContent({
              type: this.name,
              attrs: { highlightId, page: parsePage(page), section: section || null },
              content: text ? [{ type: "text", text }] : [],
            })
            .command(({ tr }) => {
              moveCaretBelow(tr);
              return true;
            })
            .run(),
    };
  },
});
