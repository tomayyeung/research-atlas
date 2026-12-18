"use client";

import clsx from "clsx";
import { Dialog as RDialog, DropdownMenu, Popover as RPopover } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";

const panel = "z-50 border border-line-strong bg-surface shadow-popover";

// ---------------------------------------------------------------------------
// Dropdown menu
// ---------------------------------------------------------------------------

export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;

export function MenuContent({
  className,
  children,
  align = "start",
  sideOffset = 4,
  ...props
}: ComponentProps<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align={align}
        sideOffset={sideOffset}
        className={clsx(panel, "min-w-[180px] py-0", className)}
        {...props}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

export function MenuHeader({ children }: { children: ReactNode }) {
  return <div className="border-b border-line px-3 py-[7px] eyebrow">{children}</div>;
}

const menuRow =
  "flex cursor-pointer items-start gap-2.5 px-3 py-[7px] outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-selected";

/** Menu row: optional icon, title, optional description, optional trailing check. */
export function MenuItem({
  icon,
  title,
  description,
  checked,
  marker,
  className,
  ...props
}: {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
  checked?: boolean;
  marker?: ReactNode;
} & Omit<ComponentProps<typeof DropdownMenu.Item>, "title">) {
  return (
    <DropdownMenu.Item className={clsx(menuRow, checked && "bg-selected", className)} {...props}>
      {marker && <span className="flex h-4 items-center">{marker}</span>}
      {icon && <Icon name={icon} size={16} className="mt-px text-fg-2" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-label text-fg">{title}</span>
        {description && <span className="text-caption text-fg-3">{description}</span>}
      </span>
      {checked && <Icon name="check" size={14} className="mt-px text-fg" />}
    </DropdownMenu.Item>
  );
}

/**
 * Toggle row (role="menuitemcheckbox" + aria-checked), styled like MenuItem with `checked`. The
 * menu stays open on select by default, so several rows can be toggled in a row.
 */
export function MenuCheckboxItem({
  icon,
  title,
  description,
  className,
  onSelect,
  ...props
}: {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
} & Omit<ComponentProps<typeof DropdownMenu.CheckboxItem>, "title">) {
  return (
    <DropdownMenu.CheckboxItem
      className={clsx(menuRow, "data-[state=checked]:bg-selected", className)}
      onSelect={onSelect}
      {...props}
    >
      {icon && <Icon name={icon} size={16} className="mt-px text-fg-2" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-label text-fg">{title}</span>
        {description && <span className="text-caption text-fg-3">{description}</span>}
      </span>
      <DropdownMenu.ItemIndicator className="flex">
        <Icon name="check" size={14} className="mt-px text-fg" />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.CheckboxItem>
  );
}

/** Menu row that is a plain link (downloads, navigation), styled like MenuItem. */
export function MenuLinkItem({
  icon,
  title,
  description,
  className,
  ...props
}: {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
} & Omit<ComponentProps<"a">, "title">) {
  return (
    <DropdownMenu.Item asChild className={clsx(menuRow, className)}>
      <a {...props}>
        {icon && <Icon name={icon} size={16} className="mt-px text-fg-2" />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-label text-fg">{title}</span>
          {description && <span className="text-caption text-fg-3">{description}</span>}
        </span>
      </a>
    </DropdownMenu.Item>
  );
}

export const MenuRadioGroup = DropdownMenu.RadioGroup;

/** Single-choice menu row (select menus). The checked row gets a check mark. */
export function MenuRadioItem({
  title,
  marker,
  className,
  ...props
}: { title: ReactNode; marker?: ReactNode } & Omit<ComponentProps<typeof DropdownMenu.RadioItem>, "title">) {
  return (
    <DropdownMenu.RadioItem
      className={clsx(menuRow, "items-center data-[state=checked]:bg-selected", className)}
      {...props}
    >
      {marker && <span className="flex h-4 items-center">{marker}</span>}
      <span className="min-w-0 flex-1 truncate text-label text-fg">{title}</span>
      <DropdownMenu.ItemIndicator className="flex">
        <Icon name="check" size={14} className="text-fg" />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );
}

export function MenuFooter({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("border-t border-line bg-subtle px-3 pt-[7px] pb-2", className)}>{children}</div>;
}

export const MenuSeparator = () => <DropdownMenu.Separator className="h-px bg-line" />;

// ---------------------------------------------------------------------------
// Popover (filter dropdowns, tag editor)
// ---------------------------------------------------------------------------

export const Popover = RPopover.Root;
export const PopoverTrigger = RPopover.Trigger;
export const PopoverClose = RPopover.Close;
export const PopoverAnchor = RPopover.Anchor;

export function PopoverContent({
  className,
  align = "start",
  sideOffset = 4,
  ...props
}: ComponentProps<typeof RPopover.Content>) {
  return (
    <RPopover.Portal>
      <RPopover.Content align={align} sideOffset={sideOffset} className={clsx(panel, className)} {...props} />
    </RPopover.Portal>
  );
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

export const Dialog = RDialog.Root;
export const DialogTrigger = RDialog.Trigger;
export const DialogClose = RDialog.Close;

export function DialogContent({
  title,
  description,
  children,
  footer,
  className,
  ...props
}: {
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
} & ComponentProps<typeof RDialog.Content>) {
  return (
    <RDialog.Portal>
      {/* Same z-index as panels: a dialog opened over a popover or another dialog is portaled
          later, so its backdrop covers (and dims) them. */}
      <RDialog.Overlay className="fixed inset-0 z-50 bg-[#0d141a]/40" />
      <RDialog.Content
        className={clsx(
          panel,
          "fixed top-[6vh] left-1/2 flex max-h-[88vh] w-[min(720px,calc(100vw-32px))] -translate-x-1/2 flex-col",
          className,
        )}
        {...props}
      >
        <div className="flex items-center gap-2 border-b border-line py-2.5 pr-3 pl-4">
          <div className="min-w-0 flex-1">
            <RDialog.Title className="text-heading">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="text-caption text-fg-3">{description}</RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{title}</RDialog.Description>
            )}
          </div>
          <RDialog.Close
            aria-label="Close"
            className="inline-flex size-7 items-center justify-center text-fg-2 hover:bg-subtle hover:text-fg"
          >
            <Icon name="x" size={14} />
          </RDialog.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="flex items-center gap-2 border-t border-line bg-subtle px-4 py-2.5">{footer}</div>}
      </RDialog.Content>
    </RDialog.Portal>
  );
}
