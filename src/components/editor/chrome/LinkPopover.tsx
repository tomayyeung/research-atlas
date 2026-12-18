"use client";

import type { Editor } from "@tiptap/core";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/form";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/overlays";
import { isAllowedHref } from "../extensions";
import { normalizeHref } from "./editorModel";

/** Where the link popover opens (the selection) and the link being edited, if any. */
export type LinkTarget = { rect: DOMRect; href: string };

/** Read the selection's position and current link, to open the link popover there. */
export function linkTargetFor(editor: Editor): LinkTarget {
  const { view, state } = editor;
  const { from, to } = state.selection;
  const start = view.coordsAtPos(from);
  const end = view.coordsAtPos(to);
  const right = end.top === start.top ? Math.max(end.right, start.left + 1) : start.left + 1;
  return {
    rect: new DOMRect(start.left, start.top, right - start.left, start.bottom - start.top),
    href: (editor.getAttributes("link").href as string | undefined) ?? "",
  };
}

/** Small popover (Link button, the bubble's link, Mod-K) to add, change or remove a link. */
export function LinkPopover({
  editor,
  target,
  onClose,
}: {
  editor: Editor;
  target: LinkTarget | null;
  onClose: () => void;
}) {
  return (
    <Popover open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={{ current: { getBoundingClientRect: () => target?.rect ?? new DOMRect() } }} />
      <PopoverContent
        aria-label="Edit link"
        side="bottom"
        align="start"
        className="w-[340px] p-3"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        {target && <LinkForm key={target.href} editor={editor} href={target.href} onDone={onClose} />}
      </PopoverContent>
    </Popover>
  );
}

function LinkForm({ editor, href, onDone }: { editor: Editor; href: string; onDone: () => void }) {
  const [value, setValue] = useState(href);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();

  const remove = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onDone();
  };

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const next = normalizeHref(value);
    if (!next) return remove();
    if (!isAllowedHref(next)) {
      setError("Use a web address (https://…), an email address or a link within the notes (#…).");
      return;
    }
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: value.trim(), marks: [{ type: "link", attrs: { href: next } }] });
    } else {
      chain.extendMarkRange("link").setLink({ href: next });
    }
    chain.run();
    onDone();
  };

  return (
    <form onSubmit={apply} className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="text-label text-fg-2">
        Link address
      </label>
      <input
        id={fieldId}
        autoFocus
        className={inputClass}
        value={value}
        placeholder="https://… or name@example.org"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
      />
      {error && (
        <p id={`${fieldId}-error`} role="alert" className="text-caption text-error">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        {href && (
          <Button variant="ghost" className="px-1.5! text-error!" onClick={remove}>
            Remove link
          </Button>
        )}
        <span className="flex-1" />
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary">
          Apply
        </Button>
      </div>
    </form>
  );
}
