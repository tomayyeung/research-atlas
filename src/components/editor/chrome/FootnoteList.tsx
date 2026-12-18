"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { getFootnotes } from "../extensions";
import { FOOTNOTES_ANCHOR } from "./OutlinePanel";

/**
 * Footnotes listed under the document (read-only). Clicking one selects its marker in the text;
 * Enter then opens the marker's editor.
 */
export function FootnoteList({ editor }: { editor: Editor }) {
  const footnotes = useEditorState({ editor, selector: ({ editor }) => getFootnotes(editor.state) });
  if (footnotes.length === 0) return null;

  return (
    <section
      id={FOOTNOTES_ANCHOR}
      aria-label="Footnotes"
      className="mt-6 flex flex-col gap-2.5 border-t border-line pt-2.5 font-sans"
    >
      <h2 className="eyebrow">Footnotes</h2>
      <ol className="flex flex-col gap-[3px] text-body-sm text-fg-2">
        {footnotes.map((footnote) => (
          <li key={footnote.id}>
            <button
              type="button"
              title="Show this footnote in the text"
              onClick={() => editor.chain().focus().setNodeSelection(footnote.pos).scrollIntoView().run()}
              className="text-left hover:text-fg"
            >
              <strong className="font-semibold">{footnote.number}. </strong>
              {footnote.text || <em className="text-fg-3">Empty footnote</em>}
              {footnote.page && (
                <>
                  {" ("}
                  <span className="text-link underline underline-offset-2">p. {footnote.page}</span>
                  {")"}
                </>
              )}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
