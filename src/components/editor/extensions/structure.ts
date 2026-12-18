import type { Attributes } from "@tiptap/core";
import { OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";

/**
 * Lists and tables, trimmed to the attributes the notes schema stores. Tiptap's extra attributes
 * (ordered-list `type`, cell `colwidth` / `align`) would otherwise appear in every saved document.
 */

export const NotesOrderedList = OrderedList.extend({
  addAttributes() {
    const { start } = (this.parent?.() ?? {}) as Attributes;
    return { start };
  },
});

export const NotesTaskList = TaskList;
export const NotesTaskItem = TaskItem.configure({ nested: true });

function spanAttributes(parent: object | undefined): Attributes {
  const { colspan, rowspan } = (parent ?? {}) as Attributes;
  return { colspan, rowspan };
}

const NotesTableCell = TableCell.extend({
  addAttributes() {
    return spanAttributes(this.parent?.());
  },
});

const NotesTableHeader = TableHeader.extend({
  addAttributes() {
    return spanAttributes(this.parent?.());
  },
});

/** Column resizing stays off: widths aren't part of the schema (tables size to their content). */
export const NotesTables = [
  TableKit.configure({ table: { resizable: false }, tableCell: false, tableHeader: false }),
  NotesTableCell,
  NotesTableHeader,
];
