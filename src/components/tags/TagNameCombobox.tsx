"use client";

import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState, type Ref } from "react";
import { Icon } from "@/components/icons/Icon";
import { inputClass } from "@/components/ui/form";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/overlays";
import { Tag } from "@/components/ui/Tag";
import { TAG_NAME_MAX, type TagColor } from "@/lib/domain";
import { formatCount } from "@/lib/format";
import { suggestTags, type Suggestion } from "@/lib/tag-suggestions";

type Item = { kind: "tag"; id: string; name: string; count: number } | { kind: "create"; name: string };

/**
 * Tag name box with suggestions (ARIA combobox). Focusing it lists the tags of the selected type
 * you've used before, most used first; typing filters them and offers to create a new tag.
 * Focus stays in the input; the list is driven by aria-activedescendant.
 */
export function TagNameCombobox({
  typeName,
  color,
  suggestions,
  applied,
  value,
  onValueChange,
  onPick,
  disabled,
  inputRef,
}: {
  typeName: string;
  color: TagColor;
  suggestions: Suggestion[];
  /** Lower-cased names already on the paper for this type. */
  applied: ReadonlySet<string>;
  value: string;
  onValueChange: (value: string) => void;
  onPick: (pick: { id?: string; name: string }) => void;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const list = useMemo(() => suggestTags(suggestions, value, applied), [suggestions, value, applied]);
  const items: Item[] = useMemo(
    () => [
      ...list.matches.map((m) => ({ kind: "tag" as const, ...m })),
      ...(list.create ? [{ kind: "create" as const, name: list.create }] : []),
    ],
    [list],
  );
  const activeIndex = items.length ? Math.min(active, items.length - 1) : -1;
  const optionId = (i: number) => `${id}-opt-${i}`;
  const lower = typeName.toLowerCase();

  const hint = list.alreadyAdded
    ? `“${value.trim()}” is already added.`
    : items.length === 0
      ? suggestions.length === 0
        ? `No ${lower} tags yet. Type a name to create one.`
        : value.trim()
          ? null
          : `All your ${lower} tags are already added. Type a name to create one.`
      : null;
  const showList = open && !disabled && (items.length > 0 || hint !== null);

  useEffect(() => {
    if (!showList || activeIndex < 0) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionId is derived from the stable id
  }, [showList, activeIndex]);

  function pick(item: Item) {
    onPick(item.kind === "tag" ? { id: item.id, name: item.name } : { name: item.name });
    setActive(0);
  }

  return (
    <Popover open={showList} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={anchorRef} className="min-w-0 flex-1">
          <input
            ref={inputRef}
            role="combobox"
            aria-label="Tag name"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && activeIndex >= 0 ? optionId(activeIndex) : undefined}
            autoComplete="off"
            value={value}
            disabled={disabled}
            maxLength={TAG_NAME_MAX}
            placeholder={`Add a ${lower} tag`}
            className={inputClass}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onChange={(e) => {
              onValueChange(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!showList) return setOpen(true);
                if (!items.length) return;
                const step = e.key === "ArrowDown" ? 1 : -1;
                setActive((activeIndex + step + items.length) % items.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (showList && activeIndex >= 0) pick(items[activeIndex]!);
                else if (value.trim()) onPick({ name: value });
              } else if (e.key === "Tab") {
                setOpen(false);
              }
            }}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        sideOffset={2}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        // Keep focus in the input when the list (or its scrollbar) is clicked.
        onMouseDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
        }}
        className="max-h-[min(260px,var(--radix-popover-content-available-height))] min-w-[220px] overflow-y-auto py-1"
        style={{ width: "var(--radix-popper-anchor-width)" }}
      >
        <ul role="listbox" id={listId} aria-label={`Your ${lower} tags`}>
          {items.map((item, i) => (
            <li
              key={item.kind === "tag" ? item.id : "create"}
              id={optionId(i)}
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== activeIndex && setActive(i)}
              onClick={() => pick(item)}
              className={clsx(
                "flex h-[28px] cursor-pointer items-center gap-2 px-3 select-none",
                i === activeIndex && "bg-selected",
                item.kind === "create" && i > 0 && "border-t border-line",
              )}
            >
              {item.kind === "tag" ? (
                <>
                  <Tag color={color} name={item.name} className="min-w-0 truncate" />
                  <span className="flex-1" />
                  <span className="font-mono text-mono-sm text-fg-3">
                    {item.count ? `${formatCount(item.count)} ${item.count === 1 ? "paper" : "papers"}` : "unused"}
                  </span>
                </>
              ) : (
                <>
                  <Icon name="plus" size={12} className="text-fg-2" />
                  <span className="min-w-0 truncate text-body-sm text-fg">
                    Create <span className="font-medium">“{item.name}”</span>
                  </span>
                  <span className="flex-1" />
                  <span className="text-caption text-fg-3">new {lower} tag</span>
                </>
              )}
            </li>
          ))}
        </ul>
        {hint && <p className="px-3 py-1.5 text-caption text-fg-3">{hint}</p>}
      </PopoverContent>
    </Popover>
  );
}
