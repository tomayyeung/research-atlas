import clsx from "clsx";
import { iconData, type IconName } from "./icon-data";

export type { IconName };

type IconProps = {
  name: IconName;
  /** Rendered size in px. Icons are drawn on a 16px grid (brief §5.4). */
  size?: 11 | 12 | 14 | 16 | 32;
  className?: string;
  /** Accessible label. Omit for decorative icons next to visible text. */
  label?: string;
};

/**
 * Square-cap line icons exported from the Figma design system. They draw in currentColor, so set
 * the color with a text-* class on the icon or its parent.
 */
export function Icon({ name, size = 16, className, label }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      className={clsx("shrink-0", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      // Static markup generated at build time from design/icons (scripts/build-icons.mjs).
      dangerouslySetInnerHTML={{ __html: iconData[name] }}
    />
  );
}
