import clsx from "clsx";
import type { ComponentProps } from "react";
import { Icon } from "@/components/icons/Icon";
import { FLAGS, type Flag } from "@/lib/domain";

/**
 * Star / Recommend / My research toggle (design system "Flag Toggle", 44:1269). The label says
 * what the button does when off ("Star") and the state when on ("Starred").
 */
export function FlagToggle({
  flag,
  on,
  className,
  ...props
}: { flag: Flag; on: boolean } & Omit<ComponentProps<"button">, "children">) {
  const meta = FLAGS.find((f) => f.value === flag)!;
  return (
    <button
      type="button"
      aria-pressed={on}
      className={clsx(
        "inline-flex shrink-0 items-center gap-1.5 border px-2.5 py-[5px] text-label disabled:opacity-60",
        on ? "border-neutral-strong bg-selected text-fg" : "border-line-strong bg-surface text-fg-2 hover:bg-subtle",
        className,
      )}
      {...props}
    >
      <Icon
        name={on ? meta.activeIcon : meta.icon}
        size={16}
        className={clsx(on && flag === "starred" && "text-warn")}
      />
      {on ? meta.label : meta.offLabel}
    </button>
  );
}
