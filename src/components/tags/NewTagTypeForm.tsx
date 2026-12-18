"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { createTagType } from "@/app/actions/tags";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/form";
import { useEscapeToCancel } from "@/components/ui/useEscapeToCancel";
import type { TagOptions } from "@/lib/data/tags";
import { nextTagColor, normalizeName, TAG_TYPE_NAME_MAX, type TagColor, type TagType } from "@/lib/domain";
import { ColorSwatches } from "./ColorSwatches";

/**
 * Name + color for a new tag type. Used inline in the tag editor ("New tag type…") and at the
 * bottom of the Manage tag types dialog.
 */
export function NewTagTypeForm({
  types,
  onCreated,
  onCancel,
  autoFocus,
  refocusAfterCreate = true,
  submitLabel = "Create type",
}: {
  types: TagType[];
  onCreated: (id: string, options: TagOptions) => void;
  /** Shows a Cancel button (and lets Escape cancel) when given. */
  onCancel?: () => void;
  autoFocus?: boolean;
  /** Put focus back in the name box after creating, ready for another (off when the form closes). */
  refocusAfterCreate?: boolean;
  submitLabel?: string;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<TagColor>(() => nextTagColor(types));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false); // guards repeat submits; controls stay enabled so focus isn't lost
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const cancel = useCallback(() => onCancel?.(), [onCancel]);
  useEscapeToCancel(ref, Boolean(onCancel), cancel);

  const duplicate = types.find((t) => t.name.toLowerCase() === normalizeName(name).toLowerCase());

  function submit() {
    const clean = normalizeName(name);
    if (!clean || busy.current) return;
    if (duplicate) {
      setError(`You already have a tag type called “${duplicate.name}”.`);
      return;
    }
    setError(null);
    busy.current = true;
    startTransition(async () => {
      try {
        const result = await createTagType(clean, color);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setName("");
        setColor(nextTagColor(result.options.types));
        if (refocusAfterCreate) inputRef.current?.focus();
        onCreated(result.id, result.options);
      } catch {
        setError("Couldn't reach the server. Try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <div ref={ref} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          aria-label="New tag type name"
          value={name}
          autoFocus={autoFocus}
          maxLength={TAG_TYPE_NAME_MAX}
          aria-busy={pending || undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="New type, e.g. Gene or Cell line"
          className={inputClass}
        />
        <ColorSwatches value={color} onChange={setColor} label="Tag type color" />
      </div>
      <div className="flex items-center gap-1.5">
        <p role={error ? "alert" : undefined} className="min-w-0 flex-1 text-caption text-error">
          {error}
        </p>
        {onCancel && (
          <Button onClick={() => !pending && onCancel()} aria-disabled={pending || undefined}>
            Cancel
          </Button>
        )}
        <Button
          variant="primary"
          icon="plus"
          onClick={submit}
          disabled={!normalizeName(name)}
          aria-disabled={pending || undefined}
        >
          {pending ? "Creating…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}
