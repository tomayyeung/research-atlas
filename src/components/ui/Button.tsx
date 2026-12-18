import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";

export type ButtonVariant = "primary" | "secondary" | "ghost";

const base =
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border px-2.5 py-[5px] text-label disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "border-teal bg-teal text-on-accent not-disabled:hover:border-teal-hover not-disabled:hover:bg-teal-hover",
  secondary: "border-line-strong bg-surface text-fg not-disabled:hover:bg-subtle",
  ghost: "border-transparent bg-transparent text-link not-disabled:hover:bg-teal-soft",
};

export function buttonClass(variant: ButtonVariant = "secondary", className?: string) {
  return clsx(base, variants[variant], className);
}

type CommonProps = {
  variant?: ButtonVariant;
  icon?: IconName;
  iconRight?: IconName;
  children?: ReactNode;
};

export function Button({
  variant = "secondary",
  icon,
  iconRight,
  children,
  className,
  type = "button",
  ...props
}: CommonProps & ComponentProps<"button">) {
  return (
    <button type={type} className={buttonClass(variant, className)} {...props}>
      {icon && <Icon name={icon} size={14} />}
      {children}
      {iconRight && <Icon name={iconRight} size={12} />}
    </button>
  );
}

export function ButtonLink({
  variant = "secondary",
  icon,
  iconRight,
  children,
  className,
  ...props
}: CommonProps & ComponentProps<typeof Link>) {
  return (
    <Link className={buttonClass(variant, className)} {...props}>
      {icon && <Icon name={icon} size={14} />}
      {children}
      {iconRight && <Icon name={iconRight} size={12} />}
    </Link>
  );
}

/** Square bordered icon button (26px or 28px). Always pass a label for screen readers. */
export function IconButton({
  icon,
  label,
  size = 28,
  className,
  type = "button",
  ...props
}: { icon: IconName; label: string; size?: 26 | 28 } & Omit<ComponentProps<"button">, "children">) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center border border-line-strong bg-surface text-fg-2 enabled:hover:bg-subtle enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-50",
        size === 26 ? "size-[26px]" : "size-7",
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={14} />
    </button>
  );
}
