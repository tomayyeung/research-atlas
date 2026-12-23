"use client";

import clsx from "clsx";
import { useEffect, useId, useRef } from "react";
import { Icon } from "@/components/icons/Icon";
import { formatShortcut, type BlockAction } from "../blocks";
import { useIsApple } from "./shortcuts";

/** Next enabled index from `from` in direction `step` (wrapping), or -1 if none is enabled. */
export function nextEnabled(items: BlockAction[], from: number, step: 1 | -1): number {
  for (let i = 1; i <= items.length; i++) {
    const index = (((from + step * i) % items.length) + items.length) % items.length;
    if (!items[index]!.disabledReason) return index;
  }
  return -1;
}

export function firstEnabled(items: BlockAction[]): number {
  return items.findIndex((item) => !item.disabledReason);
}

/**
 * The highlighted row: the one picked for this query if it is still usable, else the first
 * usable one (items can arrive after the query changes, so this is derived, not stored).
 */
export function activeIndex(items: BlockAction[], picked: { query: string; index: number }, query: string): number {
  const item = picked.query === query ? items[picked.index] : undefined;
  return item && !item.disabledReason ? picked.index : firstEnabled(items);
}

/**
 * The block catalog as a listbox: icon (or H2/H3 glyph), title, one-line description and
 * shortcut (or the Markdown to type, like "---"). Used by the `/` menu and the block handle's "+". Keyboard handling is the owner's.
 */
export function BlockMenuList({
  items,
  active,
  onActiveChange,
  onChoose,
  labelledBy,
  className,
  id: idProp,
}: {
  /** Listbox id (options are `${id}-${index}`); generated when omitted. */
  id?: string;
  items: BlockAction[];
  active: number;
  onActiveChange: (index: number) => void;
  onChoose: (item: BlockAction) => void;
  labelledBy?: string;
  className?: string;
}) {
  const apple = useIsApple();
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (items.length === 0) {
    return <p className="px-3 py-2.5 text-body-sm text-fg-3">No matching blocks.</p>;
  }

  return (
    <div
      ref={listRef}
      id={id}
      role="listbox"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : "Blocks"}
      aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
      className={clsx("max-h-[min(340px,50vh)] overflow-y-auto py-1", className)}
    >
      {items.map((item, index) => (
        <div
          key={item.id}
          id={`${id}-${index}`}
          data-index={index}
          role="option"
          aria-selected={index === active}
          aria-disabled={item.disabledReason ? true : undefined}
          title={item.disabledReason}
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => !item.disabledReason && index !== active && onActiveChange(index)}
          onClick={() => !item.disabledReason && onChoose(item)}
          className={clsx(
            "flex cursor-pointer items-start gap-2.5 px-3 py-1.5 select-none",
            index === active && "bg-selected",
            item.disabledReason && "cursor-not-allowed opacity-50",
          )}
        >
          <span className="mt-px flex size-[26px] shrink-0 items-center justify-center border border-line bg-surface text-fg-2">
            {item.glyph ? (
              <span className="text-[11px] leading-none font-semibold">{item.glyph}</span>
            ) : (
              <Icon name={item.icon} size={16} />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-label text-fg">{item.title}</span>
            <span className="text-caption text-fg-3">{item.disabledReason ?? item.description}</span>
          </span>
          {(item.shortcut || item.typed) && (
            <span className="mt-0.5 shrink-0 font-mono text-mono-sm text-fg-3">
              {item.shortcut ? formatShortcut(item.shortcut, apple) : item.typed}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
