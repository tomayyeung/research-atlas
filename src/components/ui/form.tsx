import clsx from "clsx";
import type { ComponentProps, ReactNode } from "react";

export const inputClass =
  "h-7 w-full min-w-0 border border-line-strong bg-surface px-2 text-body-sm text-fg placeholder:text-fg-3 focus:border-neutral-strong focus:outline-none disabled:bg-subtle disabled:text-fg-3";

export const textareaClass =
  "w-full min-w-0 resize-y border border-line-strong bg-surface px-2 py-1.5 text-body-sm text-fg placeholder:text-fg-3 focus:border-neutral-strong focus:outline-none";

/**
 * Labelled form control. An `error` replaces the hint; its id is `${htmlFor}-error`, for the
 * control's aria-describedby.
 */
export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={clsx("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-label text-fg-2">
        {label}
      </label>
      {children}
      {error ? (
        <p id={htmlFor && `${htmlFor}-error`} className="text-caption text-error">
          {error}
        </p>
      ) : (
        hint && <p className="text-caption text-fg-3">{hint}</p>
      )}
    </div>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={clsx(inputClass, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={clsx(inputClass, "pr-6", className)} {...props} />;
}

export function FormSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3.5 last:border-b-0">
      <div className="flex items-baseline gap-2">
        <h3 className="text-title">{title}</h3>
        {aside && <span className="text-caption text-fg-3">{aside}</span>}
      </div>
      {children}
    </section>
  );
}
