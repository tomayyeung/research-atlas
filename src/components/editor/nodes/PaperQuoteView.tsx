"use client";

import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import clsx from "clsx";
import { PageField } from "./PageField";

/** Quote from the paper: the quoted text (editable), then its page chip and source section. */
export function PaperQuoteView({ node, updateAttributes }: ReactNodeViewProps) {
  const { page, section, highlightId } = node.attrs as {
    page: number | null;
    section: string | null;
    highlightId: string | null;
  };
  const caption = [section, highlightId ? "inserted from your highlights" : null].filter(Boolean).join(" · ");

  return (
    <NodeViewWrapper as="blockquote" className="paper-quote flex">
      <span contentEditable={false} className="w-[3px] shrink-0 bg-neutral-strong" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5 pl-3.5">
        <NodeViewContent
          className={clsx("paper-quote-text text-fg-2 italic", node.content.size === 0 && "is-empty")}
          data-placeholder="Quote from the paper"
        />
        <footer contentEditable={false} className="flex items-center gap-1.5 font-sans not-italic">
          <PageField page={page} highlightId={highlightId} onChange={(next) => updateAttributes({ page: next })} />
          {caption && <span className="text-caption text-fg-3">{caption}</span>}
        </footer>
      </div>
    </NodeViewWrapper>
  );
}
