"use client";

import { useCallback, useRef, useState, useTransition, type ComponentProps } from "react";
import { deleteTagType, updateTagType } from "@/app/actions/tags";
import { Icon } from "@/components/icons/Icon";
import { Button, IconButton } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/form";
import {
  Dialog,
  DialogClose,
  DialogContent,
  Menu,
  MenuContent,
  MenuHeader,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/overlays";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { TagSwatch } from "@/components/ui/Tag";
import { useEscapeToCancel } from "@/components/ui/useEscapeToCancel";
import type { TagOptions, TagTypeOption } from "@/lib/data/tags";
import { normalizeName, TAG_COLORS, TAG_TYPE_NAME_MAX, type TagColor } from "@/lib/domain";
import { NewTagTypeForm } from "./NewTagTypeForm";

type OptionsResult = { ok: true; options: TagOptions } | { ok: false; error: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function ColorMenu({
  typeName,
  color,
  disabled,
  onChange,
}: {
  typeName: string;
  color: TagColor;
  disabled?: boolean;
  onChange: (color: TagColor) => void;
}) {
  const label = TAG_COLORS.find((c) => c.value === color)?.label ?? color;
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        aria-label={`Color of ${typeName}: ${label}`}
        title="Change color"
        className="flex h-7 shrink-0 items-center gap-1 border border-line-strong bg-surface px-1.5 outline-none focus-visible:border-neutral-strong enabled:hover:bg-subtle disabled:opacity-50 data-[state=open]:border-neutral-strong"
      >
        <TagSwatch color={color} size="md" />
        <Icon name="chevron-down" size={11} className="text-fg-2" />
      </MenuTrigger>
      <MenuContent className="w-[170px]">
        <MenuHeader>Color</MenuHeader>
        <div className="py-1">
          <MenuRadioGroup value={color} onValueChange={(value) => onChange(value as TagColor)}>
            {TAG_COLORS.map((c) => (
              <MenuRadioItem key={c.value} value={c.value} title={c.label} marker={<TagSwatch color={c.value} />} />
            ))}
          </MenuRadioGroup>
        </div>
      </MenuContent>
    </Menu>
  );
}

function TypeRow({
  type,
  types,
  unsaved,
  onOptionsChange,
  onTypeDeleted,
}: {
  type: TagTypeOption;
  types: TagTypeOption[];
  /** Tags of this type on the paper being added, not saved yet. */
  unsaved: number;
  onOptionsChange: (options: TagOptions) => void;
  onTypeDeleted?: (typeId: string, moveTo: string | null) => void;
}) {
  const [draft, setDraft] = useState(type.name);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Controls stay enabled while saving (disabling the focused one would drop keyboard focus to
  // <body>); this guard ignores repeat submits instead.
  const busy = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);

  // The saved name can change underneath the draft (after saving, or from another row's merge).
  const [savedName, setSavedName] = useState(type.name);
  if (type.name !== savedName) {
    setSavedName(type.name);
    setDraft(type.name);
  }

  const others = types.filter((t) => t.id !== type.id);
  const moveTo = target === "delete" ? null : ((others.find((t) => t.id === target) ?? others[0] ?? null)?.id ?? null);
  const dirty = normalizeName(draft) !== type.name;
  const isLast = types.length <= 1;
  const total = type.tagCount + unsaved;

  const revert = useCallback(() => {
    setDraft(type.name);
    setError(null);
  }, [type.name]);
  useEscapeToCancel(nameRef, dirty, revert);

  function run(action: () => Promise<OptionsResult>, onDone?: () => void) {
    if (busy.current) return;
    busy.current = true;
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        onDone?.();
        onOptionsChange(result.options);
      } catch {
        setError("Couldn't reach the server. Try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  function saveName() {
    const clean = normalizeName(draft);
    if (!dirty) {
      setDraft(type.name); // drop stray whitespace
      return;
    }
    if (!clean) {
      setError("Give the tag type a name.");
      return;
    }
    const clash = others.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (clash) {
      setError(`You already have a tag type called “${clash.name}”.`);
      return;
    }
    run(() => updateTagType(type.id, { name: clean }));
  }

  return (
    <li className="px-4 py-2.5">
      <div className="flex items-center gap-2">
        <ColorMenu
          typeName={type.name}
          color={type.color}
          onChange={(color) => color !== type.color && run(() => updateTagType(type.id, { color }))}
        />
        <input
          ref={nameRef}
          aria-label={`Name of tag type ${type.name}`}
          value={draft}
          maxLength={TAG_TYPE_NAME_MAX}
          aria-busy={pending || undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              saveName();
            }
          }}
          className={inputClass}
        />
        <span className="w-[64px] shrink-0 text-right font-mono text-mono-sm text-fg-3">{plural(total, "tag")}</span>
        <IconButton
          icon="trash"
          label={isLast ? "You need at least one tag type" : `Delete tag type ${type.name}`}
          disabled={isLast}
          onClick={() => setConfirming(true)}
        />
      </div>
      {error && (
        <p role="alert" className="mt-1 text-caption text-error">
          {error}
        </p>
      )}
      {confirming && !isLast && (
        <div className="mt-2 flex flex-col gap-2 border border-line bg-subtle p-2.5">
          <p className="text-body-sm text-fg">
            Delete “{type.name}”?{" "}
            {total
              ? `It has ${plural(total, "tag")}${unsaved ? ` (${unsaved} on the paper you’re adding)` : ""}. Choose what happens to them:`
              : "It has no tags."}
          </p>
          {total > 0 && (
            <SelectMenu
              label={`Tags in ${type.name}`}
              value={moveTo ?? "delete"}
              onValueChange={setTarget}
              options={[
                ...others.map((t) => ({
                  value: t.id,
                  label: `Move them to ${t.name}`,
                  marker: <TagSwatch color={t.color} />,
                })),
                { value: "delete", label: "Delete them and remove them from papers" },
              ]}
            />
          )}
          <div className="flex justify-end gap-1.5">
            <Button onClick={() => !pending && setConfirming(false)} aria-disabled={pending || undefined}>
              Cancel
            </Button>
            <Button
              icon="trash"
              className="text-error!"
              aria-disabled={pending || undefined}
              onClick={() => {
                const destination = total ? moveTo : null;
                run(
                  () => deleteTagType(type.id, destination),
                  () => onTypeDeleted?.(type.id, destination),
                );
              }}
            >
              {pending ? "Deleting…" : "Delete type"}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Manage tag types (no mockup; built from the design system): rename, recolor and delete the
 * user's types, or add new ones. Every change is saved straight away.
 */
export function ManageTagTypesDialog({
  open,
  onOpenChange,
  options,
  unsavedCounts,
  onOptionsChange,
  onTypeDeleted,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: TagOptions;
  /** Per type id: tags shown in the editor that aren't saved yet (Add paper). */
  unsavedCounts?: ReadonlyMap<string, number>;
  onOptionsChange: (options: TagOptions) => void;
  onTypeDeleted?: (typeId: string, moveTo: string | null) => void;
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Tag types"
        description="Group your tags by type. Renaming or recoloring a type changes all of its tags."
        className="w-[min(560px,calc(100vw-32px))]!"
        onCloseAutoFocus={onCloseAutoFocus}
        footer={
          <>
            <p className="flex-1 text-caption text-fg-3">Changes are saved as you make them.</p>
            <DialogClose asChild>
              <Button>Done</Button>
            </DialogClose>
          </>
        }
      >
        <ul aria-label="Your tag types" className="divide-y divide-line">
          {options.types.map((type) => (
            <TypeRow
              key={type.id}
              type={type}
              types={options.types}
              unsaved={unsavedCounts?.get(type.id) ?? 0}
              onOptionsChange={onOptionsChange}
              onTypeDeleted={onTypeDeleted}
            />
          ))}
        </ul>
        <div className="border-t border-line px-4 py-3">
          <p className="mb-1.5 text-label text-fg-2">Add a tag type</p>
          <NewTagTypeForm
            types={options.types}
            submitLabel="Add type"
            onCreated={(_id, next) => onOptionsChange(next)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
