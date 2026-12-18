"use client";

import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useState } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/overlays";
import { connectChrome } from "./chromeStorage";
import { CitePageForm } from "./CitePageForm";

type Prompt = { pos: number; left: number; top: number; height: number };

/**
 * The "Page citation" block's prompt: a page field at the caret. The chip is inserted only when
 * the page is confirmed; Esc / clicking away inserts nothing. Opened through the editor's chrome
 * storage (`openPagePrompt`), so the `/` menu, the block handle and the toolbar can all use it.
 */
export function PagePrompt({ editor }: { editor: Editor }) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);

  const open = useCallback(() => {
    // Two frames later: the command that opened it refocuses the editor in a frame (Tiptap's
    // focus()), which would otherwise take focus from the field and close the prompt.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const pos = editor.state.selection.to;
        const coords = editor.view.coordsAtPos(pos);
        setPrompt({ pos, left: coords.left, top: coords.top, height: Math.max(coords.bottom - coords.top, 14) });
      }),
    );
  }, [editor]);

  useEffect(() => {
    connectChrome(editor, { openPagePrompt: open });
    return () => {
      if (!editor.isDestroyed) connectChrome(editor, { openPagePrompt: null });
    };
  }, [editor, open]);

  const close = (page: number | null) => {
    const target = prompt;
    setPrompt(null);
    if (!target || editor.isDestroyed) return;
    const pos = Math.min(target.pos, editor.state.doc.content.size);
    const chain = editor.chain().focus().setTextSelection(pos);
    if (page !== null) chain.insertPageChip(page);
    chain.run();
  };

  return (
    <Popover open={prompt !== null} onOpenChange={(next) => !next && close(null)}>
      <PopoverAnchor asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed w-0"
          style={prompt ? { left: prompt.left, top: prompt.top, height: prompt.height } : { left: -9999, top: -9999 }}
        />
      </PopoverAnchor>
      {prompt && (
        <PopoverContent
          aria-label="Cite a page of the paper"
          side="bottom"
          align="start"
          className="w-auto"
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <CitePageForm framed={false} onCite={(page) => close(page)} onCancel={() => close(null)} />
        </PopoverContent>
      )}
    </Popover>
  );
}
