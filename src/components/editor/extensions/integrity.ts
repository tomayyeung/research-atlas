import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import { idPrefix, isSafeId, newId } from "./ids";

/** Set on transactions that only repair ids / labels, so autosave and history can tell them apart. */
export const INTEGRITY_META = "notesIntegrity";

type Keyed = { node: PMNode; pos: number; prefix: string };

/**
 * Repair document invariants in `tr` (appending steps; returns whether anything changed):
 * - every heading, finding, figure and footnote has a unique, safe `id`. When an id appears
 *   twice (paste, split), the node that already had it before the change keeps it.
 * - findings are labelled F1…Fn in document order.
 * - at most one heading per `auto` marker (a pasted copy of "Paper details" becomes a plain heading).
 */
export function repairDocument(tr: Transaction, previousOwners?: () => Map<string, number>): boolean {
  const keyed: Keyed[] = [];
  const findings: { node: PMNode; pos: number }[] = [];
  const autoSeen = new Set<string>();
  let changed = false;

  tr.doc.descendants((node, pos) => {
    const prefix = idPrefix(node);
    if (prefix) keyed.push({ node, pos, prefix });
    if (node.type.name === "finding") findings.push({ node, pos });
    if (node.type.name === "heading" && node.attrs.auto) {
      if (autoSeen.has(node.attrs.auto)) {
        tr.setNodeAttribute(pos, "auto", null);
        changed = true;
      }
      autoSeen.add(node.attrs.auto);
    }
    return true;
  });

  // Who keeps each id: the node that held it before this change if it still does, else the first.
  // (Previous owners are only worked out when there is a duplicate: this runs on every keystroke.)
  const ids = keyed.map((k) => k.node.attrs.id).filter(isSafeId);
  const owners = new Set(ids).size < ids.length && previousOwners ? previousOwners() : new Map<string, number>();
  const keeper = new Map<string, number>();
  for (const { node, pos } of keyed) {
    const id = node.attrs.id;
    if (!isSafeId(id)) continue;
    if (!keeper.has(id) || owners.get(id) === pos) keeper.set(id, pos);
  }

  const used = new Set(keeper.keys());
  for (const { node, pos, prefix } of keyed) {
    const id = node.attrs.id;
    if (isSafeId(id) && keeper.get(id) === pos) continue;
    let fresh = newId(prefix);
    while (used.has(fresh)) fresh = newId(prefix);
    used.add(fresh);
    tr.setNodeAttribute(pos, "id", fresh);
    changed = true;
  }

  findings.forEach(({ node, pos }, i) => {
    const label = `F${i + 1}`;
    if (node.attrs.label !== label) {
      tr.setNodeAttribute(pos, "label", label);
      changed = true;
    }
  });

  return changed;
}

/** Where each id lived before `transactions`, mapped into the new document. */
function ownersBefore(oldState: EditorState, transactions: readonly Transaction[]) {
  const mapping = new Mapping(transactions.flatMap((tr) => tr.mapping.maps));
  const owners = new Map<string, number>();
  oldState.doc.descendants((node, pos) => {
    if (idPrefix(node) && isSafeId(node.attrs.id)) {
      const result = mapping.mapResult(pos, 1);
      if (!result.deleted) owners.set(node.attrs.id, result.pos);
    }
    return true;
  });
  return owners;
}

export const NotesIntegrity = Extension.create({
  name: "notesIntegrity",

  onCreate() {
    const tr = this.editor.state.tr;
    if (repairDocument(tr)) {
      this.editor.view.dispatch(tr.setMeta(INTEGRITY_META, true).setMeta("addToHistory", false));
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("notesIntegrity"),
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          if (transactions.every((tr) => tr.getMeta(INTEGRITY_META))) return null;
          const tr = newState.tr;
          const changed = repairDocument(tr, () => ownersBefore(oldState, transactions));
          return changed ? tr.setMeta(INTEGRITY_META, true) : null;
        },
      }),
    ];
  },
});
