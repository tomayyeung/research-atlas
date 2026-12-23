"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { createFigureType } from "@/app/actions/figures";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/form";
import { useEscapeToCancel } from "@/components/ui/useEscapeToCancel";
import { normalizeName } from "@/lib/domain";
import { MAX_FIGURE_TYPE_NAME, type FigureType } from "@/lib/figures/model";

/**
 * Name box for a new figure type: in the type picker ("New type…") and at the bottom of the
 * Manage figure types dialog.
 */
export function NewFigureTypeForm({
  types,
  onCreated,
  onCancel,
  autoFocus,
  submitLabel = "Add type",
}: {
  types: FigureType[];
  onCreated: (id: string, types: FigureType[]) => void;
  /** Shows a Cancel button (and lets Escape cancel) when given. */
  onCancel?: () => void;
  autoFocus?: boolean;
  submitLabel?: string;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false); // guards repeat submits; controls stay enabled so focus isn't lost
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const cancel = useCallback(() => onCancel?.(), [onCancel]);
  useEscapeToCancel(ref, Boolean(onCancel), cancel);

  function submit() {
    const clean = normalizeName(name);
    if (!clean || busy.current) return;
    const duplicate = types.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (duplicate) {
      setError(`You already have a figure type called “${duplicate.name}”.`);
      return;
    }
    setError(null);
    busy.current = true;
    startTransition(async () => {
      try {
        const result = await createFigureType(clean);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setName("");
        inputRef.current?.focus();
        onCreated(result.id, result.types);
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
          aria-label="New figure type name"
          value={name}
          autoFocus={autoFocus}
          maxLength={MAX_FIGURE_TYPE_NAME}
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
          placeholder="e.g. Flow cytometry"
          className={inputClass}
        />
        {!onCancel && (
          <Button
            variant="primary"
            icon="plus"
            onClick={submit}
            disabled={!normalizeName(name)}
            aria-disabled={pending || undefined}
          >
            {pending ? "Adding…" : submitLabel}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-caption text-error">
          {error}
        </p>
      )}
      {onCancel && (
        <div className="flex justify-end gap-1.5">
          <Button onClick={() => !pending && onCancel()} aria-disabled={pending || undefined}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon="plus"
            onClick={submit}
            disabled={!normalizeName(name)}
            aria-disabled={pending || undefined}
          >
            {pending ? "Adding…" : submitLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
