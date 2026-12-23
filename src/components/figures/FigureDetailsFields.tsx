"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import type { FigureDetailsInput } from "@/app/actions/figures";
import { Field, Input, textareaClass } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/SelectMenu";
import {
  MAX_FIGURE_CAPTION,
  MAX_FIGURE_LABEL,
  MAX_FIGURE_TITLE,
  type FigureSource,
  type FigureType,
} from "@/lib/figures/model";
import { FigureTypePicker } from "./FigureTypePicker";

/**
 * The figure details form fields (label, title, caption, type, source, page), shared by Upload
 * figure (Figures page), the detail panel's edit mode and Capture figure (PDF viewer).
 *
 * The exported API is the contract the PDF viewer's Capture figure form codes against: keep the
 * exports and props stable. The type is the user's own list (FigureTypePicker: "New type…",
 * "Manage types…").
 */

export type FigureDetailsValue = {
  label: string;
  title: string;
  caption: string;
  typeId: string | null;
  source: FigureSource;
  /** The page input's text ("" for none). */
  sourcePage: string;
};

export function emptyFigureDetails(partial: Partial<FigureDetailsValue> = {}): FigureDetailsValue {
  return { label: "", title: "", caption: "", typeId: null, source: "main", sourcePage: "", ...partial };
}

/** Form value → updateFigure / uploadFigure input. An unparseable page becomes null. */
export function toFigureDetailsInput(value: FigureDetailsValue): FigureDetailsInput {
  const page = Number.parseInt(value.sourcePage, 10);
  return {
    label: value.label,
    title: value.title,
    caption: value.caption,
    typeId: value.typeId,
    source: value.source,
    sourcePage: Number.isInteger(page) && page > 0 ? page : null,
  };
}

/** Append the details to an uploadFigure FormData. */
export function appendFigureDetails(formData: FormData, value: FigureDetailsValue) {
  const input = toFigureDetailsInput(value);
  formData.set("label", input.label ?? "");
  formData.set("title", input.title ?? "");
  formData.set("caption", input.caption ?? "");
  formData.set("typeId", input.typeId ?? "");
  formData.set("source", input.source ?? "main");
  formData.set("sourcePage", input.sourcePage ? String(input.sourcePage) : "");
}

export type FigureDetailsFieldsProps = {
  value: FigureDetailsValue;
  onChange: (next: FigureDetailsValue) => void;
  /** The user's figure types, in display order. */
  types: FigureType[];
  /** Called with the fresh list after a type is created (or renamed/deleted) from the picker. */
  onTypesChange: (types: FigureType[]) => void;
  /** Prefix for input ids (several forms can be on one page). */
  idPrefix: string;
  /** Capture from the PDF fixes source and page: they're shown read-only. */
  fixedSource?: { source: "main"; page: number };
  disabled?: boolean;
  /** Focus the label input on mount. */
  autoFocus?: boolean;
};

const SOURCE_OPTIONS = [
  { value: "main", label: "Main paper" },
  { value: "supplement", label: "Supplement" },
];

/** A fixed value shown in place of an input (Capture figure sets source and page). */
function ReadOnlyValue({ children, mono }: { children: ReactNode; mono?: boolean }) {
  return (
    <div
      aria-readonly
      className={clsx(
        "flex h-7 items-center border border-line bg-subtle px-2 text-fg-2",
        mono ? "font-mono text-mono" : "text-body-sm",
      )}
    >
      {children}
    </div>
  );
}

export function FigureDetailsFields({
  value,
  onChange,
  types,
  onTypesChange,
  idPrefix,
  fixedSource,
  disabled,
  autoFocus,
}: FigureDetailsFieldsProps) {
  const set = (patch: Partial<FigureDetailsValue>) => onChange({ ...value, ...patch });
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[minmax(80px,112px)_minmax(0,1fr)] gap-3">
        <Field label="Label" htmlFor={id("label")}>
          <Input
            id={id("label")}
            value={value.label}
            maxLength={MAX_FIGURE_LABEL}
            placeholder="Fig 2B"
            disabled={disabled}
            autoFocus={autoFocus}
            onChange={(e) => set({ label: e.target.value })}
          />
        </Field>
        <Field label="Title" htmlFor={id("title")}>
          <Input
            id={id("title")}
            value={value.title}
            maxLength={MAX_FIGURE_TITLE}
            placeholder="What it shows, in a few words"
            disabled={disabled}
            onChange={(e) => set({ title: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Caption" htmlFor={id("caption")}>
        <textarea
          id={id("caption")}
          className={clsx(textareaClass, "min-h-[64px] disabled:bg-subtle disabled:text-fg-3")}
          rows={3}
          value={value.caption}
          maxLength={MAX_FIGURE_CAPTION}
          placeholder="The figure legend, or your own description"
          disabled={disabled}
          onChange={(e) => set({ caption: e.target.value })}
        />
      </Field>
      <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_64px] gap-3">
        <Field label="Type" htmlFor={id("type")}>
          <FigureTypePicker
            id={id("type")}
            types={types}
            value={value.typeId}
            onChange={(typeId) => set({ typeId })}
            onTypesChange={onTypesChange}
            disabled={disabled}
          />
        </Field>
        <Field label="Source">
          {fixedSource ? (
            <ReadOnlyValue>Main paper</ReadOnlyValue>
          ) : (
            <SelectMenu
              label="Source"
              value={value.source}
              options={SOURCE_OPTIONS}
              onValueChange={(source) => set({ source: source as FigureSource })}
              disabled={disabled}
            />
          )}
        </Field>
        <Field label="Page" htmlFor={fixedSource ? undefined : id("page")}>
          {fixedSource ? (
            <ReadOnlyValue mono>{fixedSource.page}</ReadOnlyValue>
          ) : (
            <Input
              id={id("page")}
              inputMode="numeric"
              value={value.sourcePage}
              placeholder="—"
              disabled={disabled}
              className="font-mono text-mono"
              onChange={(e) => set({ sourcePage: e.target.value.replace(/\D/g, "").slice(0, 5) })}
            />
          )}
        </Field>
      </div>
      {fixedSource && (
        <p className="-mt-1.5 text-caption text-fg-3">Source and page come from the PDF region you captured.</p>
      )}
    </div>
  );
}
