"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { Field, FormSection, inputClass, textareaClass } from "@/components/ui/form";
import { FORM_KEY, type DetailErrors, type DetailField, type DetailsForm, type LookupNote } from "@/lib/paper-details";

/**
 * The Identifier and Details sections shared by Add paper and Edit details. The dialogs own the
 * state; these only render it.
 */

/** Identifier box + Fetch metadata, with the lookup's outcome (and anything else) underneath. */
export function IdentifierSection({
  aside = "DOI, PubMed ID, arXiv ID or article URL",
  value,
  onChange,
  onFetch,
  looking,
  note,
  autoFocus,
  children,
}: {
  aside?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  onFetch: () => void;
  looking: boolean;
  note: LookupNote | null;
  autoFocus?: boolean;
  /** Shown between the box and the lookup's outcome (Add paper: what reading the PDF found). */
  children?: ReactNode;
}) {
  return (
    <FormSection title="Identifier" aside={aside}>
      <div className="flex gap-1.5">
        <input
          aria-label="Identifier"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onFetch();
            }
          }}
          placeholder="e.g. 10.1016/j.cell.2023.04.112, 37301234 or arXiv:2401.01234"
          className={`${inputClass} font-mono text-mono`}
          autoFocus={autoFocus}
        />
        <Button icon="refresh" onClick={onFetch} disabled={looking || !value.trim()}>
          {looking ? "Fetching…" : "Fetch metadata"}
        </Button>
      </div>
      {children}
      {note && (
        <p
          role="status"
          className={`flex items-start gap-1.5 text-body-sm ${
            note.tone === "ok" ? "text-ok" : note.tone === "warn" ? "text-fg-2" : "text-error"
          }`}
        >
          <Icon name={note.tone === "ok" ? "check" : note.tone === "warn" ? "file" : "x"} size={14} className="mt-px" />
          {note.message}
        </p>
      )}
    </FormSection>
  );
}

const SUFFIX: Record<DetailField, string> = {
  title: "title",
  authors: "authors",
  journal: "journal",
  volume: "volume",
  issue: "issue",
  pages: "pages",
  publishedOn: "published",
  doi: "doi",
  pmid: "pmid",
  arxivId: "arxiv",
  sourceUrl: "url",
};

/** The id of a field's control in PaperDetailsFields (to focus it). */
export const detailFieldId = (idPrefix: string, field: DetailField) => `${idPrefix}-${SUFFIX[field]}`;

/** Title, authors, journal, volume, issue, pages, published date and identifiers. */
export function PaperDetailsFields({
  form,
  onChange,
  errors = {},
  idPrefix,
}: {
  form: DetailsForm;
  onChange: (key: keyof DetailsForm, value: string) => void;
  /** Shown under their fields. */
  errors?: DetailErrors;
  /** Prefix for the controls' ids (two dialogs may be in the page at once). */
  idPrefix: string;
}) {
  const id = (field: DetailField) => detailFieldId(idPrefix, field);
  /** Props for a field's control: value, change handler, and its error state. */
  const control = (field: DetailField) => ({
    id: id(field),
    value: form[FORM_KEY[field]],
    onChange: (e: { target: { value: string } }) => onChange(FORM_KEY[field], e.target.value),
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `${id(field)}-error` : undefined,
  });
  const invalid = (field: DetailField) => errors[field] && "border-error!";

  return (
    <FormSection title="Details">
      <Field label="Title" htmlFor={id("title")} error={errors.title}>
        <textarea {...control("title")} rows={2} className={clsx(textareaClass, invalid("title"))} required />
      </Field>
      <Field label="Authors" htmlFor={id("authors")} hint="One per line, as Family, Given." error={errors.authors}>
        <textarea
          {...control("authors")}
          rows={3}
          placeholder={"Lee, Jae-min\nOkafor, Ngozi"}
          className={clsx(textareaClass, invalid("authors"))}
        />
      </Field>
      <div className="grid grid-cols-6 gap-3">
        <Field label="Journal" htmlFor={id("journal")} error={errors.journal} className="col-span-3">
          <input {...control("journal")} className={clsx(inputClass, invalid("journal"))} />
        </Field>
        <Field label="Volume" htmlFor={id("volume")} error={errors.volume}>
          <input {...control("volume")} className={clsx(inputClass, invalid("volume"))} />
        </Field>
        <Field label="Issue" htmlFor={id("issue")} error={errors.issue}>
          <input {...control("issue")} className={clsx(inputClass, invalid("issue"))} />
        </Field>
        <Field label="Pages" htmlFor={id("pages")} error={errors.pages}>
          <input {...control("pages")} className={clsx(inputClass, invalid("pages"))} />
        </Field>
        <Field
          label="Published"
          htmlFor={id("publishedOn")}
          hint="YYYY-MM-DD"
          error={errors.publishedOn}
          className="col-span-2"
        >
          <input
            {...control("publishedOn")}
            placeholder="2023-06-08"
            className={clsx(inputClass, "font-mono", invalid("publishedOn"))}
          />
        </Field>
        <Field label="DOI" htmlFor={id("doi")} error={errors.doi} className="col-span-2">
          <input {...control("doi")} className={clsx(inputClass, "font-mono", invalid("doi"))} />
        </Field>
        <Field label="PMID" htmlFor={id("pmid")} error={errors.pmid}>
          <input {...control("pmid")} inputMode="numeric" className={clsx(inputClass, "font-mono", invalid("pmid"))} />
        </Field>
        <Field label="arXiv ID" htmlFor={id("arxivId")} error={errors.arxivId}>
          <input {...control("arxivId")} className={clsx(inputClass, "font-mono", invalid("arxivId"))} />
        </Field>
        <Field label="Source link" htmlFor={id("sourceUrl")} error={errors.sourceUrl} className="col-span-6">
          <input
            {...control("sourceUrl")}
            type="url"
            placeholder="https://"
            className={clsx(inputClass, invalid("sourceUrl"))}
          />
        </Field>
      </div>
    </FormSection>
  );
}
