"use client";

import clsx from "clsx";
import { Toolbar } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";
import { useIsApple, withShortcut } from "./shortcuts";

/** Tool button look (design "Tool", 51:710): 28px high; active = selected background + strong border. */
export function toolClass(active?: boolean, className?: string) {
  return clsx(
    "inline-flex h-7 shrink-0 items-center justify-center gap-[5px] border px-1.5 text-label whitespace-nowrap outline-none",
    "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sel-line",
    "disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
    active
      ? "border-line-strong bg-selected text-fg"
      : "border-transparent text-fg-2 not-disabled:not-aria-disabled:hover:bg-subtle not-disabled:not-aria-disabled:hover:text-fg",
    className,
  );
}

/** The B / I / U / S glyphs (13/18; italic regular, the others semibold). */
export function Glyph({ children, style }: { children: ReactNode; style: "bold" | "italic" | "underline" | "strike" }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-block min-w-[11px] text-center text-[13px] leading-[18px]",
        style === "italic" ? "font-normal italic" : "font-semibold",
        style === "underline" && "underline underline-offset-2",
        style === "strike" && "line-through",
      )}
    >
      {children}
    </span>
  );
}

type Compact = "wider" | "wide" | "pinned";

/**
 * Class for a tool's text label that turns icon-only on narrower windows (still read out), so the
 * whole toolbar fits from 1024px up: "wider" below 1600px, "wide" below 1400px. "pinned" (the view
 * toggle, outside the scrolling tools) below 1140px and from 1400 to 1600px, where the tools'
 * labels need its room.
 */
export function compactTextClass(compact?: Compact) {
  return clsx(
    compact === "wider" && "max-[1600px]:sr-only",
    compact === "wide" && "max-[1400px]:sr-only",
    compact === "pinned" && "max-[1140px]:sr-only min-[1400px]:max-[1600px]:sr-only",
  );
}

/** Tooltip of a tool: "Bold (⌘B)", or "Divider (type ---)" for a block made by typing Markdown. */
export function toolTitle(label: string, shortcut: string | undefined, apple: boolean, typed?: string): string {
  return typed && !shortcut ? `${label} (type ${typed})` : withShortcut(label, shortcut, apple);
}

type ToolButtonProps = {
  /** Accessible name (also the tooltip, with the shortcut). */
  label: string;
  shortcut?: string;
  /** Markdown that makes this block when typed ("---"), for the tooltip when there's no `shortcut`. */
  typed?: string;
  icon?: IconName;
  glyph?: ReactNode;
  /** Visible text next to the icon ("Link", "Table" …). */
  text?: string;
  /** Hide the visible text on narrower windows (icon only; the name and tooltip stay), see `compactTextClass`. */
  compact?: Compact;
  /** Toggle state; omit for plain actions. */
  active?: boolean;
  /** A feature that isn't available yet: shown disabled (but focusable) with this tooltip. */
  unavailable?: string;
} & Omit<ComponentProps<typeof Toolbar.Button>, "children">;

/**
 * A button in the formatting toolbar or the selection bubble. Mouse clicks don't take focus away
 * from the document, so the selection stays where it was.
 */
export function ToolButton({
  label,
  shortcut,
  typed,
  icon,
  glyph,
  text,
  active,
  unavailable,
  compact,
  className,
  onClick,
  ...props
}: ToolButtonProps) {
  const apple = useIsApple();
  return (
    <Toolbar.Button
      type="button"
      aria-label={text === label ? undefined : label}
      aria-pressed={active === undefined ? undefined : active}
      aria-disabled={unavailable ? true : undefined}
      title={unavailable ?? toolTitle(label, shortcut, apple, typed)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={unavailable ? undefined : onClick}
      className={toolClass(active, className)}
      {...props}
    >
      {icon && <Icon name={icon} size={16} />}
      {glyph}
      {text && <span className={compactTextClass(compact)}>{text}</span>}
    </Toolbar.Button>
  );
}

export function ToolSeparator({ className }: { className?: string }) {
  return <Toolbar.Separator className={clsx("mx-[5px] h-5 w-px shrink-0 bg-line", className)} />;
}
