"use client";

import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/bits";
import { tagColors } from "@/components/ui/Tag";
import { normalizeName, type TagType } from "@/lib/domain";
import { ManageTagTypesDialog } from "./ManageTagTypesDialog";
import { NewTagTypeForm } from "./NewTagTypeForm";
import { TagNameCombobox } from "./TagNameCombobox";
import { TagTypeSelect } from "./TagTypeSelect";
import { useTagOptions } from "./useTagOptions";

/** A tag on the paper (or about to be): an existing tag has an id; `type` is a display fallback. */
export type PickedTag = { id?: string; name: string; typeId: string; type?: TagType };

const FALLBACK_TYPE: TagType = { id: "", name: "Tag", color: "gray", position: 0 };

/**
 * Tag editor used by the Add-paper dialog and the entry page: the paper's tags as removable chips,
 * then a row to add one — the type (the user's own types, plus "New tag type…" and "Manage tag
 * types…") and a name box that suggests the tags of that type used before.
 */
export function TagPicker({
  tags,
  onAdd,
  onRemove,
  onTypeDeleted,
  disabled,
}: {
  tags: PickedTag[];
  /** Return a promise to have the suggestions refreshed once the change is saved. */
  onAdd: (tag: PickedTag) => void | Promise<unknown>;
  onRemove: (tag: PickedTag) => void | Promise<unknown>;
  /**
   * A type was deleted in Manage tag types. Tags not saved yet (Add paper) must follow the choice
   * made there: move to `moveTo` (a type) or go away (null).
   */
  onTypeDeleted?: (typeId: string, moveTo: TagType | null) => void;
  disabled?: boolean;
}) {
  const { options, error, setOptions, reload } = useTagOptions();
  const [typeId, setTypeId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [creatingType, setCreatingType] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const typeTriggerRef = useRef<HTMLButtonElement>(null);

  const types = useMemo(() => options?.types ?? [], [options]);
  const typesById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const type = (typeId ? typesById.get(typeId) : undefined) ?? types[0] ?? null;

  const suggestions = useMemo(
    () => (type && options ? options.tags.filter((t) => t.typeId === type.id) : []),
    [options, type],
  );
  const applied = useMemo(
    () => new Set(tags.filter((t) => t.typeId === type?.id).map((t) => t.name.toLowerCase())),
    [tags, type],
  );

  // Tags shown here that aren't saved yet (Add paper), so Manage tag types can count them.
  const unsavedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tags) if (!t.id) counts.set(t.typeId, (counts.get(t.typeId) ?? 0) + 1);
    return counts;
  }, [tags]);

  // Focus moves that must wait for a re-render (leaving the new-type form swaps the row's inputs).
  // Done in an effect, after the commit: an animation frame can fire before the input exists, and
  // a surrounding Radix dialog refocuses itself when the focused input is removed.
  const [focusRequest, setFocusRequest] = useState<{ target: "name" | "type"; n: number } | null>(null);
  useEffect(() => {
    if (!focusRequest) return;
    (focusRequest.target === "name" ? nameRef.current : typeTriggerRef.current)?.focus();
  }, [focusRequest]);
  const focusLater = useCallback(
    (target: "name" | "type") => setFocusRequest((r) => ({ target, n: (r?.n ?? 0) + 1 })),
    [],
  );

  const afterSave = (result: void | Promise<unknown>) => {
    if (result instanceof Promise) result.then(() => reload());
  };
  const cancelNewType = useCallback(() => {
    setCreatingType(false);
    focusLater("type");
  }, [focusLater]);

  function add(pick: { id?: string; name: string }) {
    if (!type) return;
    const clean = normalizeName(pick.name);
    setName("");
    if (!clean || applied.has(clean.toLowerCase())) return;
    // Reuse the existing tag (and its spelling) when the name matches one, ignoring case.
    const existing = pick.id
      ? suggestions.find((s) => s.id === pick.id)
      : suggestions.find((s) => s.name.toLowerCase() === clean.toLowerCase());
    afterSave(onAdd({ id: existing?.id, name: existing?.name ?? clean, typeId: type.id, type }));
  }

  const chips = (
    <ul className="flex flex-wrap gap-1" aria-label="Tags">
      {tags.map((tag) => {
        const tagType = typesById.get(tag.typeId) ?? tag.type ?? FALLBACK_TYPE;
        return (
          <li
            key={`${tag.typeId}:${tag.name.toLowerCase()}`}
            title={`${tagType.name}: ${tag.name}`}
            className={clsx("inline-flex items-center gap-1 py-px pr-0.5 pl-[5px] text-tag", tagColors[tagType.color])}
          >
            {tag.name}
            <button
              type="button"
              disabled={disabled}
              onClick={() => afterSave(onRemove(tag))}
              aria-label={`Remove tag ${tag.name}`}
              className="inline-flex size-3.5 items-center justify-center opacity-70 hover:opacity-100"
            >
              <Icon name="x" size={11} />
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col gap-2">
      {tags.length > 0 ? chips : <p className="text-caption text-fg-3">No tags yet.</p>}

      {!options ? (
        error ? (
          <p role="alert" className="flex items-center gap-2 text-caption text-error">
            {error}
            <button type="button" onClick={() => reload()} className="text-link hover:underline">
              Retry
            </button>
          </p>
        ) : (
          <Skeleton className="h-7 w-full" />
        )
      ) : creatingType || !type ? (
        <div className="flex flex-col gap-1.5 border border-line bg-subtle p-2">
          <p className="text-label text-fg-2">{type ? "New tag type" : "Create a tag type to start tagging"}</p>
          <NewTagTypeForm
            types={types}
            autoFocus
            refocusAfterCreate={false}
            onCancel={type ? cancelNewType : undefined}
            onCreated={(id, next) => {
              setOptions(next);
              setTypeId(id);
              setCreatingType(false);
              focusLater("name");
            }}
          />
        </div>
      ) : (
        <div className="flex gap-1.5">
          <TagTypeSelect
            types={types}
            value={type.id}
            disabled={disabled}
            triggerRef={typeTriggerRef}
            onValueChange={setTypeId}
            onChosen={() => nameRef.current?.focus()}
            onNewType={() => setCreatingType(true)}
            onManage={() => setManageOpen(true)}
          />
          <TagNameCombobox
            inputRef={nameRef}
            typeName={type.name}
            color={type.color}
            suggestions={suggestions}
            applied={applied}
            value={name}
            onValueChange={setName}
            onPick={add}
            disabled={disabled}
          />
          <Button
            onClick={() => {
              add({ name });
              nameRef.current?.focus();
            }}
            disabled={disabled || !normalizeName(name)}
          >
            Add
          </Button>
        </div>
      )}

      {options && (
        <ManageTagTypesDialog
          open={manageOpen}
          onOpenChange={setManageOpen}
          options={options}
          unsavedCounts={unsavedCounts}
          onOptionsChange={setOptions}
          onTypeDeleted={(id, moveToId) => onTypeDeleted?.(id, (moveToId && typesById.get(moveToId)) || null)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            typeTriggerRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
