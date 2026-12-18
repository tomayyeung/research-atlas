import clsx from "clsx";
import type { ComponentProps } from "react";
import type { TagColor } from "@/lib/domain";

export const tagColors: Record<TagColor, string> = {
  gray: "bg-tag-gray-bg text-tag-gray-fg",
  blue: "bg-tag-blue-bg text-tag-blue-fg",
  amber: "bg-tag-amber-bg text-tag-amber-fg",
  violet: "bg-tag-violet-bg text-tag-violet-fg",
  teal: "bg-tag-teal-bg text-tag-teal-fg",
};

type TagProps = {
  color: TagColor;
  name: string;
  /** The tag's type, shown as a tooltip ("Gene: PINK1"). */
  typeName?: string;
  count?: number;
  selected?: boolean;
  className?: string;
};

const tagBase = "inline-flex shrink-0 items-center gap-1 px-[5px] py-px text-tag whitespace-nowrap";

/** Tag chip, colored by its type. */
export function Tag({ color, name, typeName, count, selected, className }: TagProps) {
  return (
    <span
      title={typeName ? `${typeName}: ${name}` : undefined}
      className={clsx(tagBase, tagColors[color], selected && "outline outline-1 outline-neutral-strong", className)}
    >
      {name}
      {count !== undefined && <span className="opacity-80">{count}</span>}
    </span>
  );
}

/** Clickable tag chip (filters). Selection is shown with a neutral outline, not color. */
export function TagButton({
  color,
  name,
  typeName,
  count,
  selected,
  className,
  ...props
}: TagProps & Omit<ComponentProps<"button">, "type" | "name" | "color">) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={typeName ? `${typeName}: ${name}` : undefined}
      className={clsx(
        tagBase,
        tagColors[color],
        "hover:outline hover:outline-1 hover:outline-line-strong",
        selected && "outline outline-1 outline-neutral-strong hover:outline-neutral-strong",
        className,
      )}
      {...props}
    >
      {name}
      {count !== undefined && <span className="opacity-80">{count}</span>}
    </button>
  );
}

const swatchColors: Record<TagColor, string> = {
  gray: "bg-tag-gray-fg",
  blue: "bg-tag-blue-fg",
  amber: "bg-tag-amber-fg",
  violet: "bg-tag-violet-fg",
  teal: "bg-tag-teal-fg",
};

/**
 * Small color sample for a tag type (menus, the tag type list): the chip's tint with a square of
 * its text color, so it reads as a color rather than as a checkbox.
 */
export function TagSwatch({ color, size = "sm" }: { color: TagColor; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-flex shrink-0 items-center justify-center",
        size === "md" ? "size-4" : "size-3",
        tagColors[color],
      )}
    >
      <span className={clsx(size === "md" ? "size-2.5" : "size-2", swatchColors[color])} />
    </span>
  );
}
