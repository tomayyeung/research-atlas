"use client";

import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import clsx from "clsx";
import { useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { CoverImage } from "@/components/ui/CoverImage";
import {
  Menu,
  MenuContent,
  MenuHeader,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/overlays";
import { clampText, MAX_CAPTION } from "@/lib/notes/limits";
import type { FigureWidth } from "@/lib/notes/schema";
import { useEditorData, type EditorFigure } from "../EditorDataContext";
import type { FigureAttrs } from "../extensions/figure";
import { findingOfFigure, listFindings } from "../extensions/finding";
import { FigurePicker } from "./FigurePicker";
import { PageField } from "./PageField";
import { useDraft } from "./useDraft";
import { usePendingEdit } from "./usePendingEdit";
import { focusDocument } from "./focus";
import { figureNodeAttrs } from "../chrome/figureInserts";

const WIDTHS: { value: FigureWidth; label: string }[] = [
  { value: "full", label: "Full" },
  { value: "wide", label: "Wide" },
  { value: "half", label: "Half" },
];

/** "Link to finding" menu value for no finding (finding ids start with "fnd_"). */
const NOT_LINKED = "none";

const toolButton =
  "inline-flex h-6 items-center gap-1 px-1.5 text-label text-fg-2 hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-selected aria-pressed:text-fg";

/**
 * Figure block: the image (from this paper's Figures), an inline caption field, a page chip, and a
 * toolbar (shown on hover, focus or selection) with width, "Link to finding", replace and delete.
 * Without an image yet it shows the upload / pick picker.
 */
export function FigureView({ node, editor, getPos, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const attrs = node.attrs as FigureAttrs;
  const { figures } = useEditorData();
  const figure = attrs.figureId ? figures.find((f) => f.id === attrs.figureId) : undefined;
  const focusToken = usePendingEdit(editor, attrs.id);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const captionRef = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useDraft(attrs.caption, (next) =>
    updateAttributes({ caption: clampText(next, MAX_CAPTION) }),
  );
  const findings = useEditorState({ editor, selector: ({ editor }) => listFindings(editor.state.doc) });
  // One finding per figure (figures.finding_id); an older doc listing it twice shows the first.
  const linked = attrs.figureId ? findingOfFigure(findings, attrs.figureId) : null;
  const choices = findings.filter((finding) => finding.id);

  const pick = (picked: EditorFigure) => {
    updateAttributes(figureNodeAttrs(picked, attrs));
    setReplaceOpen(false);
    // The inline picker unmounts once an image is chosen; keep keyboard focus in this figure.
    if (!attrs.figureId) requestAnimationFrame(() => captionRef.current?.focus());
  };

  const backToDocument = () => {
    const pos = getPos();
    if (pos !== undefined) focusDocument(editor, { node: pos });
  };

  const label = figure?.label ?? null;
  const altText = [label, attrs.caption || figure?.caption].filter(Boolean).join(" — ") || "Figure";

  return (
    <NodeViewWrapper
      as="figure"
      className={clsx(
        "group/figure relative flex flex-col gap-1.5",
        attrs.width === "half" && "w-1/2",
        attrs.width === "wide" && "w-3/4",
      )}
      data-figure-id={attrs.figureId ?? undefined}
    >
      {attrs.figureId ? (
        <div data-drag-handle="" className="h-[250px] w-full overflow-hidden border border-line bg-surface">
          <CoverImage url={figure?.url} alt={altText} fit="contain" className="size-full" />
        </div>
      ) : (
        <div className="border border-dashed border-line-strong bg-subtle p-3">
          <p className="mb-2 font-sans text-title">Add an image</p>
          <FigurePicker onPick={pick} autoFocusToken={focusToken} />
        </div>
      )}

      <figcaption className="flex items-start gap-2 font-sans text-body-sm text-fg-2">
        <span className="flex min-w-0 flex-1 items-baseline gap-1">
          {label && <strong className="shrink-0 font-semibold text-fg">{label}</strong>}
          {label && <span aria-hidden>—</span>}
          <input
            ref={captionRef}
            data-node-edit=""
            value={caption}
            maxLength={MAX_CAPTION}
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                backToDocument();
              }
            }}
            placeholder={figure?.caption || "Add a caption"}
            aria-label="Figure caption"
            className="min-w-0 flex-1 bg-transparent text-fg-2 outline-none placeholder:text-fg-3"
          />
        </span>
        <PageField page={attrs.page} onChange={(page) => updateAttributes({ page })} />
      </figcaption>

      <div
        role="toolbar"
        aria-label="Figure options"
        className={clsx(
          "absolute top-2 flex items-center gap-0.5 border border-line-strong bg-surface p-0.5 font-sans whitespace-nowrap shadow-popover",
          attrs.width === "half" ? "left-2" : "right-2",
          "opacity-0 group-focus-within/figure:opacity-100 group-hover/figure:opacity-100",
          // Keep the toolbar (and so the open menu's trigger) visible while one of its menus is open.
          (selected || replaceOpen || linkOpen) && "opacity-100",
        )}
      >
        <div role="group" aria-label="Width" className="flex">
          {WIDTHS.map((w) => (
            <button
              key={w.value}
              type="button"
              aria-pressed={attrs.width === w.value}
              className={toolButton}
              onClick={() => updateAttributes({ width: w.value })}
            >
              {w.label}
            </button>
          ))}
        </div>
        <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
        <Menu open={linkOpen} onOpenChange={setLinkOpen}>
          <MenuTrigger asChild>
            <button
              type="button"
              className={toolButton}
              disabled={!attrs.figureId || choices.length === 0}
              title={
                !attrs.figureId
                  ? "Choose an image first"
                  : choices.length === 0
                    ? "Add a finding to the notes first"
                    : linked
                      ? `Linked to ${linked.label}: change or remove the link`
                      : "Link this figure to a finding"
              }
            >
              <Icon name="link" size={14} />
              {linked ? `Linked to ${linked.label}` : "Link to finding"}
              <Icon name="chevron-down" size={12} />
            </button>
          </MenuTrigger>
          <MenuContent aria-label="Link to finding" align="end" className="w-[280px]">
            <MenuHeader>Link to finding</MenuHeader>
            <MenuRadioGroup
              value={linked?.id ?? NOT_LINKED}
              onValueChange={(value) => {
                if (attrs.figureId)
                  editor.commands.setFigureFinding(attrs.figureId, value === NOT_LINKED ? null : value);
              }}
            >
              <MenuRadioItem value={NOT_LINKED} title="Not linked" />
              {choices.map((finding) => (
                <MenuRadioItem
                  key={finding.id}
                  value={finding.id}
                  title={`${finding.label}${finding.title ? ` · ${finding.title}` : ""}`}
                />
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
        {attrs.figureId && (
          <Popover open={replaceOpen} onOpenChange={setReplaceOpen}>
            <PopoverTrigger asChild>
              <button type="button" className={toolButton} title="Replace image">
                <Icon name="image" size={14} />
                Replace
              </button>
            </PopoverTrigger>
            <PopoverContent aria-label="Choose an image" align="end" className="w-[440px] p-3">
              <FigurePicker currentId={attrs.figureId} onPick={pick} />
            </PopoverContent>
          </Popover>
        )}
        <button
          type="button"
          className={toolButton}
          aria-label="Delete image"
          title="Delete image"
          onClick={() => {
            deleteNode();
            focusDocument(editor);
          }}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
    </NodeViewWrapper>
  );
}
