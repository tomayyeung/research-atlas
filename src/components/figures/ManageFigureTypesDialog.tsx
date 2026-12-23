"use client";

import clsx from "clsx";
import { useCallback, useRef, useState, useTransition, type ComponentProps } from "react";
import { deleteFigureType, renameFigureType, reorderFigureTypes } from "@/app/actions/figures";
import { Icon } from "@/components/icons/Icon";
import { Button, IconButton } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/form";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlays";
import { useEscapeToCancel } from "@/components/ui/useEscapeToCancel";
import { normalizeName } from "@/lib/domain";
import { MAX_FIGURE_TYPE_NAME, type FigureType } from "@/lib/figures/model";
import { moveItem } from "@/lib/figures/view";
import { NewFigureTypeForm } from "./NewFigureTypeForm";

type TypesResult = { ok: true; types: FigureType[] } | { ok: false; error: string };

const moveButton =
  "inline-flex size-7 shrink-0 items-center justify-center border border-line-strong bg-surface text-fg-2 enabled:hover:bg-subtle enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-40";

function TypeRow({
  type,
  types,
  index,
  dropBefore,
  onRun,
  onMove,
  onDragStart,
  onDragEnd,
  onDragOverRow,
  onDropRow,
}: {
  type: FigureType;
  types: FigureType[];
  index: number;
  /** Show the drop marker above this row. */
  dropBefore: boolean;
  onRun: (action: () => Promise<TypesResult>) => Promise<string | null>;
  onMove: (from: number, to: number) => void;
  onDragStart: (index: number) => void;
  onDragEnd: () => void;
  onDragOverRow: (index: number, after: boolean) => void;
  onDropRow: () => void;
}) {
  const [draft, setDraft] = useState(type.name);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // The saved name can change underneath the draft (after saving).
  const [savedName, setSavedName] = useState(type.name);
  if (type.name !== savedName) {
    setSavedName(type.name);
    setDraft(type.name);
  }

  const dirty = normalizeName(draft) !== type.name;
  const revert = useCallback(() => {
    setDraft(type.name);
    setError(null);
  }, [type.name]);
  useEscapeToCancel(nameRef, dirty, revert);

  function run(action: () => Promise<TypesResult>) {
    if (busy.current) return;
    busy.current = true;
    startTransition(async () => {
      try {
        setError(await onRun(action));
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
      setError("Give the figure type a name.");
      return;
    }
    const clash = types.find((t) => t.id !== type.id && t.name.toLowerCase() === clean.toLowerCase());
    if (clash) {
      setError(`You already have a figure type called “${clash.name}”.`);
      return;
    }
    run(() => renameFigureType(type.id, clean));
  }

  const last = types.length - 1;

  return (
    <li
      ref={rowRef}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const box = e.currentTarget.getBoundingClientRect();
        onDragOverRow(index, e.clientY > box.top + box.height / 2);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDropRow();
      }}
      className={clsx(
        "relative px-4 py-2",
        dropBefore && "before:absolute before:inset-x-4 before:-top-px before:h-0.5 before:bg-neutral-strong",
      )}
    >
      <div className="flex items-center gap-1.5">
        <span
          draggable
          aria-hidden
          title="Drag to reorder"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", type.id);
            if (rowRef.current) e.dataTransfer.setDragImage(rowRef.current, 16, 16);
            onDragStart(index);
          }}
          onDragEnd={onDragEnd}
          className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center text-fg-3 hover:text-fg-2 active:cursor-grabbing"
        >
          <Icon name="grip" size={14} />
        </span>
        <input
          ref={nameRef}
          aria-label={`Name of figure type ${type.name}`}
          value={draft}
          maxLength={MAX_FIGURE_TYPE_NAME}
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
        <button
          type="button"
          className={moveButton}
          aria-label={`Move ${type.name} up`}
          title="Move up"
          disabled={index === 0}
          onClick={() => onMove(index, index - 1)}
        >
          <Icon name="chevron-down" size={14} className="rotate-180" />
        </button>
        <button
          type="button"
          className={moveButton}
          aria-label={`Move ${type.name} down`}
          title="Move down"
          disabled={index === last}
          onClick={() => onMove(index, index + 1)}
        >
          <Icon name="chevron-down" size={14} />
        </button>
        <IconButton icon="trash" label={`Delete figure type ${type.name}`} onClick={() => setConfirming(true)} />
      </div>
      {error && (
        <p role="alert" className="mt-1 pl-[22px] text-caption text-error">
          {error}
        </p>
      )}
      {confirming && (
        <div className="mt-2 ml-[22px] flex flex-col gap-2 border border-line bg-subtle p-2.5">
          <p className="text-body-sm text-fg">
            Delete “{type.name}”? Figures of this type keep their image, caption, interpretation and links. They just
            won’t have a type.
          </p>
          <div className="flex justify-end gap-1.5">
            <Button onClick={() => !pending && setConfirming(false)} aria-disabled={pending || undefined}>
              Cancel
            </Button>
            <Button
              icon="trash"
              className="text-error!"
              aria-disabled={pending || undefined}
              onClick={() => run(() => deleteFigureType(type.id))}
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
 * Manage figure types (no mockup; mirrors Manage tag types): rename inline, reorder by dragging or
 * with the arrows, delete, or add new ones. Every change is saved straight away.
 */
export function ManageFigureTypesDialog({
  open,
  onOpenChange,
  types,
  onTypesChange,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  types: FigureType[];
  /** The fresh list after every change. */
  onTypesChange: (types: FigureType[]) => void;
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}) {
  // Shown order: moves apply here at once and are saved in the background.
  const [order, setOrder] = useState(types);
  const [seen, setSeen] = useState(types);
  if (types !== seen) {
    setSeen(types);
    setOrder(types);
  }
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  const apply = useCallback(
    async (action: () => Promise<TypesResult>): Promise<string | null> => {
      try {
        const result = await action();
        if (!result.ok) return result.error;
        onTypesChange(result.types);
        return null;
      } catch {
        return "Couldn't reach the server. Try again.";
      }
    },
    [onTypesChange],
  );

  // Reorders are sent one at a time, newest order last: quick moves don't race each other, and a
  // stale response never replaces a newer order on screen.
  const queuedOrder = useRef<string[] | null>(null);
  const sending = useRef(false);

  async function sendOrder() {
    if (sending.current) return;
    sending.current = true;
    try {
      while (queuedOrder.current) {
        const ids = queuedOrder.current;
        queuedOrder.current = null;
        let result: TypesResult;
        try {
          result = await reorderFigureTypes(ids);
        } catch {
          result = { ok: false, error: "Couldn't reach the server. Try again." };
        }
        if (queuedOrder.current) continue; // a newer order is waiting; this result is stale
        if (result.ok) {
          onTypesChange(result.types);
        } else {
          setOrder(types);
          setOrderError(result.error);
        }
      }
    } finally {
      sending.current = false;
    }
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= order.length) return;
    const next = moveItem(order, from, to);
    setOrder(next);
    setOrderError(null);
    queuedOrder.current = next.map((t) => t.id);
    void sendOrder();
  }

  function endDrag() {
    setDragFrom(null);
    setDropAt(null);
  }

  function drop() {
    if (dragFrom !== null && dropAt !== null) {
      // dropAt is an insertion point in the current list; removing the dragged row shifts it.
      move(dragFrom, dropAt > dragFrom ? dropAt - 1 : dropAt);
    }
    endDrag();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Figure types"
        description="Your own list for the Type tag on figures. Renaming a type changes it on every figure."
        className="w-[min(520px,calc(100vw-32px))]!"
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
        {order.length === 0 ? (
          <p className="px-4 py-3 text-body-sm text-fg-3">No figure types yet. Add one below.</p>
        ) : (
          <ul
            aria-label="Your figure types"
            className="py-1"
            onDragLeave={(e) => e.currentTarget === e.target && setDropAt(null)}
          >
            {order.map((type, index) => (
              <TypeRow
                key={type.id}
                type={type}
                types={order}
                index={index}
                dropBefore={dragFrom !== null && dropAt === index && dropAt !== dragFrom && dropAt !== dragFrom + 1}
                onRun={apply}
                onMove={move}
                onDragStart={setDragFrom}
                onDragEnd={endDrag}
                onDragOverRow={(i, after) => setDropAt(after ? i + 1 : i)}
                onDropRow={drop}
              />
            ))}
            {dragFrom !== null && dropAt === order.length && dragFrom !== order.length - 1 && (
              <li aria-hidden className="mx-4 h-0.5 bg-neutral-strong" />
            )}
          </ul>
        )}
        {orderError && (
          <p role="alert" className="px-4 pb-2 text-caption text-error">
            {orderError}
          </p>
        )}
        <div className="border-t border-line px-4 py-3">
          <p className="mb-1.5 text-label text-fg-2">Add a figure type</p>
          <NewFigureTypeForm types={order} onCreated={(_id, next) => onTypesChange(next)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
