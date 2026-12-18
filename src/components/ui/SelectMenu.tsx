"use client";

import clsx from "clsx";
import type { ComponentProps, ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import {
  Menu,
  MenuContent,
  MenuHeader,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/overlays";

/** Looks like a text input (same height, border and focus color), opens a menu. */
export const selectTriggerClass =
  "flex h-7 w-full min-w-0 items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 text-left text-body-sm text-fg outline-none enabled:hover:bg-subtle focus-visible:border-neutral-strong data-[state=open]:border-neutral-strong disabled:cursor-not-allowed disabled:bg-subtle disabled:text-fg-3";

export type SelectOption = { value: string; label: string; marker?: ReactNode };

/**
 * App-styled replacement for a native <select>: a button that opens a single-choice menu. Extra
 * menu rows (actions such as "New tag type…") go in `footer`, below a separator.
 */
export function SelectMenu({
  label,
  value,
  options,
  onValueChange,
  placeholder = "Choose…",
  header,
  footer,
  disabled,
  className,
  contentClassName,
  onCloseAutoFocus,
  triggerRef,
}: {
  /** Accessible name; the current choice is appended ("Tag type: Gene"). */
  label: string;
  value: string;
  options: SelectOption[];
  onValueChange: (value: string) => void;
  placeholder?: string;
  header?: string;
  footer?: ReactNode;
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
  onCloseAutoFocus?: ComponentProps<typeof MenuContent>["onCloseAutoFocus"];
  triggerRef?: React.Ref<HTMLButtonElement>;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <Menu>
      <MenuTrigger
        ref={triggerRef}
        disabled={disabled}
        aria-label={`${label}: ${selected?.label ?? placeholder}`}
        className={clsx(selectTriggerClass, className)}
      >
        {selected?.marker}
        <span className={clsx("min-w-0 flex-1 truncate", !selected && "text-fg-3")}>
          {selected?.label ?? placeholder}
        </span>
        <Icon name="chevron-down" size={12} className="shrink-0 text-fg-2" />
      </MenuTrigger>
      <MenuContent
        className={clsx("min-w-(--radix-dropdown-menu-trigger-width)!", contentClassName)}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {header && <MenuHeader>{header}</MenuHeader>}
        <div className="max-h-[min(280px,50vh)] overflow-y-auto py-1">
          <MenuRadioGroup value={value} onValueChange={onValueChange}>
            {options.map((o) => (
              <MenuRadioItem key={o.value} value={o.value} title={o.label} marker={o.marker} />
            ))}
          </MenuRadioGroup>
        </div>
        {footer && (
          <>
            <MenuSeparator />
            <div className="py-1">{footer}</div>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
