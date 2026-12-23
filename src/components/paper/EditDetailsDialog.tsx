"use client";

import { useState, useTransition } from "react";
import { lookupPaperMetadata, updatePaperDetails, type DetailsResult } from "@/app/actions/papers";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import {
  checkPaperDetails,
  DETAIL_FIELDS,
  detailsToForm,
  filledNote,
  followDoiLink,
  FORM_KEY,
  formToDetails,
  LOOKUP_UNREACHABLE,
  lookupFallbackUrl,
  mergeFetched,
  PARTIAL_NOTE,
  type DetailErrors,
  type DetailField,
  type DetailsForm,
  type LookupNote,
  type StoredDetails,
} from "@/lib/paper-details";
import type { Author } from "@/lib/format";
import { detailFieldId, IdentifierSection, PaperDetailsFields } from "./PaperDetailsFields";

const ID_PREFIX = "edit-details";

export type EditablePaper = StoredDetails & { id: string };

/**
 * Edit details (entry page "…" menu, Library panel): the paper's bibliographic details, in the
 * same fields as Add paper, prefilled. Mistakes show under their field and keep the dialog open;
 * a DOI or PMID another paper already has is named. An identifier can refill the fields.
 * Mount it with a new key each time it opens, so it starts from the paper as saved.
 */
export function EditDetailsDialog({
  open,
  onOpenChange,
  paper,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paper: EditablePaper;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<DetailsForm>(() => detailsToForm(paper));
  // The authors the text was written from: lines left as they were keep these exactly.
  const [knownAuthors, setKnownAuthors] = useState<Author[]>(paper.authors);
  const [errors, setErrors] = useState<DetailErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [note, setNote] = useState<LookupNote | null>(null);
  const [looking, startLookup] = useTransition();
  const [saving, startSave] = useTransition();

  function change(key: keyof DetailsForm, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    // Editing a field clears its error.
    const field = DETAIL_FIELDS.find((f) => FORM_KEY[f] === key);
    if (field && errors[field])
      setErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
  }

  function showErrors(next: DetailErrors, first: DetailField | null) {
    setErrors(next);
    if (first) requestAnimationFrame(() => document.getElementById(detailFieldId(ID_PREFIX, first))?.focus());
  }

  function fetchDetails() {
    const value = identifier.trim();
    if (!value) return;
    setNote(null);
    startLookup(async () => {
      const result = await lookupPaperMetadata(value).catch(() => LOOKUP_UNREACHABLE);
      const fill = (fetched: StoredDetails, outcome: LookupNote) => {
        setForm((f) => mergeFetched(f, detailsToForm(fetched, lookupFallbackUrl(value))));
        setKnownAuthors((known) => [...fetched.authors, ...known]);
        setNote(outcome);
        setErrors({});
        setError(null);
      };
      if (result.ok) fill(result.metadata, filledNote(result.source));
      else if (result.partial?.title.trim()) fill(result.partial, PARTIAL_NOTE);
      else setNote({ tone: "error", message: result.error });
    });
  }

  function save() {
    setError(null);
    const details = formToDetails(followDoiLink(form, paper.doi), knownAuthors);
    const checked = checkPaperDetails(details);
    if (!checked.ok) {
      showErrors(checked.errors, checked.field);
      return;
    }
    setErrors({});
    startSave(async () => {
      const result = await updatePaperDetails(paper.id, details).catch((): DetailsResult => ({
        ok: false,
        error: "The connection to the server was lost. Check your connection and try again.",
      }));
      if (result.ok) {
        onOpenChange(false);
        toast.success("Details saved");
      } else if (result.field) {
        showErrors({ [result.field]: result.error }, result.field);
      } else {
        setError(result.error);
      }
    });
  }

  const errorCount = Object.keys(errors).length;

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        title="Edit details"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          document.getElementById(detailFieldId(ID_PREFIX, "title"))?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        description="The paper’s bibliographic details, shown in its header and used for citations and exports."
        footer={
          <>
            <p className="flex-1 text-caption text-fg-3" role={errorCount ? "alert" : undefined}>
              {errorCount
                ? `Fix the ${errorCount === 1 ? "highlighted field" : `${errorCount} highlighted fields`} to save.`
                : "Notes, figures, highlights and the PDF don’t change."}
            </p>
            <Button onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" icon="check" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save details"}
            </Button>
          </>
        }
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {error && (
            <p role="alert" className="border-b border-error/30 bg-[#fdf0ef] px-4 py-2 text-body-sm text-error">
              {error}
            </p>
          )}
          <PaperDetailsFields form={form} onChange={change} errors={errors} idPrefix={ID_PREFIX} />
          <IdentifierSection
            aside="Optional: refill the details from a DOI, PubMed ID, arXiv ID or article URL"
            value={identifier}
            onChange={setIdentifier}
            onFetch={fetchDetails}
            looking={looking}
            note={note}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
