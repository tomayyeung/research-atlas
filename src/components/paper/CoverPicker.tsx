"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { setFigureCover } from "@/app/actions/figures";
import { listEditorFigures } from "@/app/actions/notes";
import { Skeleton } from "@/components/ui/bits";
import { Button } from "@/components/ui/Button";
import { CoverImage } from "@/components/ui/CoverImage";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import type { EditorFigureData } from "@/lib/data/notes";
import { figureHeading } from "@/lib/figures/model";

type Load =
  { status: "loading" } | { status: "error"; message: string } | { status: "ready"; figures: EditorFigureData[] };

/**
 * "Choose from this paper's figures…" (brief §6.2 Replace, §6.3 "pick a figure later"): the
 * paper's figures in a grid, the current cover marked; choosing one makes it the cover (exactly
 * one per paper). Figures load when the dialog opens.
 */
export function CoverPicker({
  paperId,
  currentCoverId,
  open,
  onOpenChange,
}: {
  paperId: string;
  currentCoverId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <CoverPickerContent paperId={paperId} currentCoverId={currentCoverId} onDone={() => onOpenChange(false)} />
      )}
    </Dialog>
  );
}

function CoverPickerContent({
  paperId,
  currentCoverId,
  onDone,
}: {
  paperId: string;
  currentCoverId: string | null;
  onDone: () => void;
}) {
  const toast = useToast();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    listEditorFigures(paperId)
      .then((result) => {
        if (cancelled) return;
        setLoad(result.ok ? { status: "ready", figures: result.figures } : { status: "error", message: result.error });
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: "error", message: "Check your connection and try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [paperId, attempt]);

  const choose = (figure: EditorFigureData) => {
    if (figure.id === currentCoverId) {
      onDone();
      return;
    }
    setChoosing(figure.id);
    startTransition(async () => {
      const result = await setFigureCover(figure.id, true).catch(() => null);
      setChoosing(null);
      if (!result?.ok) {
        toast.error("Couldn’t change the cover", result?.error ?? "Check your connection and try again.");
        return;
      }
      toast.success("Cover image updated", figure.label?.trim() || undefined);
      onDone();
    });
  };

  const figuresHref = `/figures?paper=${paperId}`;

  return (
    <DialogContent
      title="Choose a cover image"
      description="Pick one of this paper’s figures. It’s shown on the Library tile and the paper’s page."
      className="w-[min(640px,calc(100vw-32px))]"
      footer={
        <>
          <Link href={figuresHref} className="text-body-sm text-link hover:underline">
            Manage on the Figures page
          </Link>
          <span className="flex-1" />
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
        </>
      }
    >
      <div className="p-4">
        {load.status === "loading" && (
          <div className="grid grid-cols-3 gap-3" aria-busy="true" aria-label="Loading figures">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-[150px]" />
            ))}
          </div>
        )}
        {load.status === "error" && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-body-sm text-error">Couldn’t load the figures. {load.message}</p>
            <Button
              icon="refresh"
              onClick={() => {
                setLoad({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </div>
        )}
        {load.status === "ready" && load.figures.length === 0 && (
          <div className="flex flex-col items-start gap-1">
            <p className="text-body-sm text-fg-2">This paper has no figures yet.</p>
            <p className="text-caption text-fg-3">
              Upload one, or capture figures from the PDF on the{" "}
              <Link href={figuresHref} className="text-link hover:underline">
                Figures page
              </Link>
              .
            </p>
          </div>
        )}
        {load.status === "ready" && load.figures.length > 0 && (
          <ul className="grid grid-cols-3 gap-3">
            {load.figures.map((figure) => {
              const current = figure.id === currentCoverId;
              const heading = figureHeading(figure);
              return (
                <li key={figure.id}>
                  <button
                    type="button"
                    disabled={pending}
                    aria-pressed={current}
                    aria-label={`${heading}${current ? " (current cover)" : ""}`}
                    onClick={() => choose(figure)}
                    className={clsx(
                      "flex w-full flex-col border bg-surface text-left outline-none focus-visible:outline-2 focus-visible:outline-sel-line enabled:hover:border-neutral-strong disabled:cursor-progress",
                      current ? "border-teal ring-1 ring-teal" : "border-line",
                    )}
                  >
                    <span className="relative block h-[104px] w-full border-b border-line bg-subtle">
                      <CoverImage url={figure.url} alt="" fit="contain" className="size-full" />
                      {current && (
                        <span className="absolute top-1.5 left-1.5 bg-teal px-1.5 text-[11px] leading-[16px] font-medium text-on-accent">
                          Cover
                        </span>
                      )}
                    </span>
                    <span className="flex min-h-[46px] flex-col gap-px px-2 py-1.5">
                      <span className="truncate text-label text-fg">{figure.label?.trim() || "Figure"}</span>
                      <span className="line-clamp-1 text-caption text-fg-3">
                        {choosing === figure.id
                          ? "Setting as cover…"
                          : figure.title.trim() || figure.caption.trim() || "No title"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </DialogContent>
  );
}
