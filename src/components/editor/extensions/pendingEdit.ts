import type { Editor } from "@tiptap/core";

/**
 * One-shot "open the editing UI of the node you are about to render" requests. Insert commands
 * register the new node's key (its id, or `pos:N` for nodes without one); the node view takes it
 * when it mounts and opens its popover / focuses its first field. Requests expire quickly so a
 * stale one can't pop open an unrelated node later.
 */
const TTL_MS = 2000;
const pending = new WeakMap<Editor, Map<string, number>>();

export function requestNodeEdit(editor: Editor, key: string) {
  const keys = pending.get(editor) ?? new Map<string, number>();
  keys.set(key, Date.now());
  pending.set(editor, keys);
}

/** Whether a fresh request is waiting for `key` (pure: safe in render / state initialisers). */
export function peekNodeEdit(editor: Editor, key: string | null | undefined): boolean {
  const requestedAt = key ? pending.get(editor)?.get(key) : undefined;
  return requestedAt !== undefined && Date.now() - requestedAt < TTL_MS;
}

/** Consume the request for `key`, returning whether there was a fresh one. */
export function takeNodeEdit(editor: Editor, key: string | null | undefined): boolean {
  const fresh = peekNodeEdit(editor, key);
  if (key) pending.get(editor)?.delete(key);
  return fresh;
}

export const posKey = (pos: number | undefined) => (pos === undefined ? null : `pos:${pos}`);
