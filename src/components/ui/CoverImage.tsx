import clsx from "clsx";
import { Icon } from "@/components/icons/Icon";

/**
 * Paper cover / figure image from a short-lived signed Storage URL. Uses a plain <img>: the URLs
 * expire, so Next's image optimizer would cache them under keys that soon stop working.
 */
export function CoverImage({
  url,
  alt,
  className,
  fit = "cover",
}: {
  url: string | null | undefined;
  alt: string;
  className?: string;
  fit?: "cover" | "contain";
}) {
  if (!url) {
    return (
      <div
        className={clsx("flex items-center justify-center bg-subtle text-fg-3", className)}
        role="img"
        aria-label={`${alt} (no image)`}
      >
        <Icon name="image" size={32} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- signed URLs; see comment above
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={clsx(fit === "cover" ? "object-cover" : "object-contain", className)}
    />
  );
}
