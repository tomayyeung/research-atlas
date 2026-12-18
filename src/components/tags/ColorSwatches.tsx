"use client";

import clsx from "clsx";
import { useRef, type KeyboardEvent } from "react";
import { TagSwatch } from "@/components/ui/Tag";
import { TAG_COLORS, type TagColor } from "@/lib/domain";

/** Pick one of the five tag colors (a radio group; arrow keys move the choice). */
export function ColorSwatches({
  value,
  onChange,
  label = "Color",
  disabled,
}: {
  value: TagColor;
  onChange: (color: TagColor) => void;
  label?: string;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent) {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const index = TAG_COLORS.findIndex((c) => c.value === value);
    const next = (index + step + TAG_COLORS.length) % TAG_COLORS.length;
    onChange(TAG_COLORS[next]!.value);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 items-center" onKeyDown={onKeyDown}>
      {TAG_COLORS.map((c, i) => {
        const checked = c.value === value;
        return (
          <button
            key={c.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={c.label}
            title={c.label}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(c.value)}
            className={clsx(
              "flex size-6 items-center justify-center border outline-none focus-visible:border-neutral-strong disabled:opacity-50",
              checked ? "border-neutral-strong bg-selected" : "border-transparent enabled:hover:border-line-strong",
            )}
          >
            <TagSwatch color={c.value} size="md" />
          </button>
        );
      })}
    </div>
  );
}
