import type { TableCellNode, TableRowNode } from "@/lib/notes/schema";

/**
 * Lays a table out on a grid so it can be drawn with flex rows. A PDF row can't hold a cell that
 * spans several rows, so a rowspan cell is drawn in its first row and the rows below get a
 * "covered" slot in its columns, drawn without a top border so the cells read as merged.
 */
export type GridSlot =
  | { kind: "cell"; cell: TableCellNode; span: number }
  | { kind: "covered"; span: number; header: boolean }
  /** Ragged rows are padded with empty slots to the table's width. */
  | { kind: "empty"; span: number };

export type TableGrid = { columns: number; rows: GridSlot[][] };

const span = (value: number | undefined) => Math.max(1, Math.floor(value ?? 1));

export function tableGrid(rows: TableRowNode[]): TableGrid {
  // occupied[r][c] = the cell (from an earlier row) that covers that position.
  const occupied: (TableCellNode | undefined)[][] = rows.map(() => []);
  const placed: GridSlot[][] = [];

  rows.forEach((row, r) => {
    const out: GridSlot[] = [];
    let c = 0;
    const flushCovered = () => {
      while (occupied[r]![c]) {
        const owner = occupied[r]![c]!;
        const last = out[out.length - 1];
        if (last?.kind === "covered" && occupied[r]![c - 1] === owner) last.span += 1;
        else out.push({ kind: "covered", span: 1, header: owner.type === "tableHeader" });
        c += 1;
      }
    };
    for (const cell of row.content) {
      flushCovered();
      const cols = span(cell.attrs?.colspan);
      const down = Math.min(span(cell.attrs?.rowspan), rows.length - r);
      for (let below = 1; below < down; below += 1)
        for (let k = 0; k < cols; k += 1) occupied[r + below]![c + k] = cell;
      out.push({ kind: "cell", cell, span: cols });
      c += cols;
    }
    flushCovered();
    // Positions past the end of this row that a cell above still covers.
    const width = occupied[r]!.length;
    while (c < width) {
      if (occupied[r]![c]) flushCovered();
      else {
        out.push({ kind: "empty", span: 1 });
        c += 1;
      }
    }
    placed.push(out);
  });

  const widthOf = (slots: GridSlot[]) => slots.reduce((sum, s) => sum + s.span, 0);
  const columns = Math.max(1, ...placed.map(widthOf));
  for (const slots of placed) for (let w = widthOf(slots); w < columns; w += 1) slots.push({ kind: "empty", span: 1 });
  return { columns, rows: placed };
}
