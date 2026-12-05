import { ValidationError } from './errors';

/** A hex's identity on the grid (DESIGN.md §4.1). */
export type Cell = readonly [col: number, row: number];

/** What a mutator accepts: one cell, or any collection of them. */
export type CellsArg = Cell | Iterable<Cell>;

/** Inclusive upper bound on either grid dimension (the largest target board is 50×50). */
export const MAX_GRID_DIM = 50;

/** Flat index of a cell; every per-hex array and mesh block uses this order. */
export function hexId(col: number, row: number, rows: number): number {
  return col * rows + row;
}

/** The cell at a flat index (inverse of {@link hexId}). */
export function cellOf(id: number, rows: number): Cell {
  return [Math.floor(id / rows), id % rows];
}

/**
 * True when `cells` is one `(col, row)` pair rather than a collection of them. A collection of two cells is an
 * array of length 2 too, so the test looks at the element types.
 */
export function isSingleCell(cells: CellsArg): cells is Cell {
  return Array.isArray(cells) && cells.length === 2 && typeof cells[0] === 'number' && typeof cells[1] === 'number';
}

/**
 * Validates `cells` against a `cols`×`rows` grid and drops duplicates, keeping the first-seen order, so each hex is
 * captured once by a command (§6.1). Returns the cells and their hex ids, index for index.
 *
 * A cell that is out of range or not a pair of integers throws: a negative index must never wrap round to the far
 * side of the grid (§4.3).
 */
export function normalizeCellIds(cells: CellsArg, cols: number, rows: number): { cells: Cell[]; ids: number[] } {
  const list: Iterable<unknown> = isSingleCell(cells) ? [cells] : cells;
  const seen = new Set<number>();
  const outCells: Cell[] = [];
  const ids: number[] = [];
  for (const cell of list) {
    if (!Array.isArray(cell) || cell.length !== 2) {
      throw new ValidationError(`not a (col, row) cell: ${JSON.stringify(cell)}`);
    }
    const [c, r] = cell as unknown[];
    if (!Number.isInteger(c) || !Number.isInteger(r)) {
      throw new ValidationError(`cell (${String(c)}, ${String(r)}) is not a pair of integers`);
    }
    const col = c as number;
    const row = r as number;
    if (col < 0 || col >= cols || row < 0 || row >= rows) {
      throw new ValidationError(`cell (${col}, ${row}) out of bounds for grid ${cols}x${rows}`);
    }
    const id = hexId(col, row, rows);
    if (seen.has(id)) continue;
    seen.add(id);
    outCells.push(Object.freeze([col, row]) as Cell);
    ids.push(id);
  }
  return { cells: outCells, ids };
}

/** {@link normalizeCellIds} without the ids. */
export function normalizeCells(cells: CellsArg, cols: number, rows: number): Cell[] {
  return normalizeCellIds(cells, cols, rows).cells;
}
