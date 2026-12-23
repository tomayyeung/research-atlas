import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import { statusMeta, type PaperStatus } from "@/lib/domain";

/** Small label above a value (journal, year, DOI …). */
export function KeyValue({
  label,
  children,
  mono,
  className,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={clsx("flex min-w-0 flex-col gap-px", className)}>
      <dt className="text-caption text-fg-3">{label}</dt>
      <dd className={clsx("break-words", mono ? "font-mono text-mono-sm" : "text-body")}>{children}</dd>
    </div>
  );
}

/** Square status marker + label (Draft / In progress / Complete). */
export function StatusLabel({ status, className }: { status: PaperStatus; className?: string }) {
  const meta = statusMeta(status);
  return (
    <span className={clsx("inline-flex items-center gap-[5px] text-body-sm text-fg-2", className)}>
      <span className={clsx("size-[7px] shrink-0", meta.marker)} aria-hidden />
      {meta.label}
    </span>
  );
}

/**
 * "p. 4" reference into the PDF. With `href` it links there (the PDF viewer); without, it is a
 * plain label (views that must not reach the PDF, such as shared links).
 */
export function PageChip({ page, href, className }: { page: number; href?: string; className?: string }) {
  const chipClass = clsx(
    "inline-flex shrink-0 items-center gap-[3px] border border-line-strong bg-subtle py-px pr-[5px] pl-1 align-baseline font-mono text-mono-sm text-link",
    className,
  );
  const content = (
    <>
      <Icon name="file" size={11} />
      p. {page}
    </>
  );
  if (href) {
    return (
      <Link
        href={href}
        className={clsx(chipClass, "not-italic no-underline hover:underline")}
        title={`Open page ${page} in the PDF viewer`}
      >
        {content}
      </Link>
    );
  }
  return (
    <span className={chipClass} title={`Page ${page} of the PDF`}>
      {content}
    </span>
  );
}

/** Visual checkbox (14px). Use inside a <label> with a hidden input, or as a read-only marker. */
export function CheckboxMark({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-flex size-3.5 shrink-0 items-center justify-center border",
        checked ? "border-neutral-strong bg-neutral-strong text-white" : "border-line-strong bg-surface",
        className,
      )}
    >
      {checked && <Icon name="check" size={11} />}
    </span>
  );
}

export function Overline({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx("eyebrow", className)}>{children}</p>;
}

/** Neutral placeholder block for loading states. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx("animate-pulse bg-selected", className)} />;
}

/** Flexible spacer for toolbars. */
export function Spacer() {
  return <div className="min-w-px flex-1" />;
}
