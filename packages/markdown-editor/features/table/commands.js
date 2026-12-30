/**
 * What can be done to rows, columns and whole tables. Each function changes a
 * transaction; `run` makes it one step of undo. They leave the header row to
 * nodes.js: whichever row comes first is the header.
 */
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import {
  cellAt, cellPos, columnCount, rowCount, rowPos,
} from './grid';

/** The table of `tr` that starts at `pos`, as it is by now. */
const current = (tr, { pos }) => ({ node: tr.doc.nodeAt(pos), pos });

const emptyCell = schema => schema.nodes.tableCell.createAndFill();

const emptyRow = (schema, count) => schema.nodes.tableRow.create(
  null, Array.from({ length: count }, () => emptyCell(schema)),
);

export const createTable = (schema, rows, columns) => schema.nodes.table.create(
  null, Array.from({ length: rows }, () => emptyRow(schema, columns)),
);

/** Puts the cursor in a cell: at the end of its text, or `offset` into it. */
export function setCaret(tr, table, row, column, offset = null) {
  const now = current(tr, table);
  const start = cellPos(now, row, column) + 2;
  const { size } = cellAt(now, row, column).firstChild.content;
  return tr.setSelection(TextSelection.create(
    tr.doc, start + (offset === null ? size : Math.min(offset, size)),
  ));
}

/** How far into its cell the cursor is, for `setCaret`. */
const caretOffset = ({ selection }) => (
  selection instanceof TextSelection ? selection.$head.parentOffset : null
);

/** The same change to every row, from the last to the first. */
function eachRow(tr, table, change) {
  const { node } = current(tr, table);
  for (let row = node.childCount - 1; row >= 0; row -= 1) change(current(tr, table), row);
  return tr;
}

export function deleteTable(tr, { pos, node }) {
  const { paragraph } = tr.doc.type.schema.nodes;
  tr.replaceWith(pos, pos + node.nodeSize, paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1));
}

function clearCells(tr, table, { top, bottom, left, right }) {
  for (let row = bottom; row >= top; row -= 1) {
    for (let column = right; column >= left; column -= 1) {
      const start = cellPos(table, row, column) + 2;
      tr.delete(start, start + cellAt(table, row, column).firstChild.content.size);
    }
  }
  return tr;
}

/** Rows and columns by the same names, so that one menu serves both. */
export const rows = {
  count: rowCount,

  insert(tr, table, at) {
    tr.insert(rowPos(table, at), emptyRow(tr.doc.type.schema, columnCount(table)));
    return setCaret(tr, table, at, table.column);
  },

  move(tr, table, by) {
    const { row, column } = table;
    const offset = caretOffset(tr);
    const moved = table.node.child(row);
    tr.delete(rowPos(table, row), rowPos(table, row + 1));
    tr.insert(rowPos(current(tr, table), row + by), moved);
    return setCaret(tr, table, row + by, column, offset);
  },

  duplicate(tr, table) {
    const { node, row, column } = table;
    tr.insert(rowPos(table, row + 1), node.child(row));
    return setCaret(tr, table, row + 1, column);
  },

  clear(tr, table) {
    const { row, column } = table;
    clearCells(tr, table, {
      top: row, bottom: row, left: 0, right: columnCount(table) - 1,
    });
    return setCaret(tr, table, row, column);
  },

  /** Without `count`, the one row the cursor is in. */
  remove(tr, table, from = table.row, count = 1) {
    if (count >= rowCount(table)) return deleteTable(tr, table);
    tr.delete(rowPos(table, from), rowPos(table, from + count));
    return setCaret(tr, table, Math.min(from, rowCount(table) - count - 1), table.column);
  },
};

export const columns = {
  count: columnCount,

  insert(tr, table, at) {
    eachRow(tr, table, (now, row) => (
      tr.insert(cellPos(now, row, at), emptyCell(tr.doc.type.schema))
    ));
    return setCaret(tr, table, table.row, at);
  },

  move(tr, table, by) {
    const offset = caretOffset(tr);
    const { column } = table;
    eachRow(tr, table, (now, row) => {
      const cell = cellAt(now, row, column);
      const pos = cellPos(now, row, column);
      tr.delete(pos, pos + cell.nodeSize);
      tr.insert(cellPos(current(tr, table), row, column + by), cell);
    });
    return setCaret(tr, table, table.row, column + by, offset);
  },

  duplicate(tr, table) {
    const { row: caretRow, column } = table;
    eachRow(tr, table, (now, row) => (
      tr.insert(cellPos(now, row, column + 1), cellAt(now, row, column))
    ));
    return setCaret(tr, table, caretRow, column + 1);
  },

  clear(tr, table) {
    const { row, column } = table;
    clearCells(tr, table, {
      top: 0, bottom: rowCount(table) - 1, left: column, right: column,
    });
    return setCaret(tr, table, row, column);
  },

  remove(tr, table, from = table.column, count = 1) {
    const left = columnCount(table) - count;
    if (left <= 0) return deleteTable(tr, table);
    eachRow(tr, table, (now, row) => (
      tr.delete(cellPos(now, row, from), cellPos(now, row, from + count))
    ));
    return setCaret(tr, table, table.row, Math.min(from, left - 1));
  },

  /** `align` is null for the default, which is left. */
  align(tr, table, align) {
    return eachRow(tr, table, (now, row) => (
      tr.setNodeAttribute(cellPos(now, row, table.column), 'align', align)
    ));
  },
};

/**
 * Writes `grid`, rows of inline content, into the table from the cell at
 * `table.row` and `table.column` on. The table grows when that is too small.
 */
export function fillCells(tr, table, grid) {
  const { row, column } = table;
  const { paragraph } = tr.doc.type.schema.nodes;
  const width = Math.max(...grid.map(({ length }) => length));
  while (rowCount(current(tr, table)) < row + grid.length) {
    rows.insert(tr, { ...current(tr, table), column: 0 }, rowCount(current(tr, table)));
  }
  while (columnCount(current(tr, table)) < column + width) {
    columns.insert(tr, { ...current(tr, table), row: 0 }, columnCount(current(tr, table)));
  }
  const now = current(tr, table);
  for (let i = grid.length - 1; i >= 0; i -= 1) {
    for (let j = width - 1; j >= 0; j -= 1) {
      const start = cellPos(now, row + i, column + j) + 1;
      const old = cellAt(now, row + i, column + j).firstChild;
      tr.replaceWith(start, start + old.nodeSize, paragraph.create(null, grid[i][j] || null));
    }
  }
  return setCaret(tr, table, row + grid.length - 1, column + width - 1);
}

/** A table with the inline content of `grid`, short rows filled up. */
export function tableOf(schema, grid) {
  const width = Math.max(...grid.map(({ length }) => length));
  const { paragraph, tableCell, tableHeader, tableRow, table } = schema.nodes;
  return table.create(null, grid.map((cells, row) => tableRow.create(
    null, Array.from({ length: width }, (unused, column) => (
      (row ? tableCell : tableHeader).create(null, paragraph.create(null, cells[column] || null))
    )),
  )));
}

/** Empties the selected cells, and leaves the cursor in the first. */
export function clearSelection(tr, table, rect) {
  clearCells(tr, table, rect);
  return setCaret(tr, table, rect.top, rect.left);
}

/** Puts `node` in place of the empty line at the cursor, cursor in it. */
export function putTable(tr, node) {
  const { $from } = tr.selection;
  const pos = $from.before();
  tr.replaceWith(pos, $from.after(), node);
  return setCaret(tr, { pos }, 0, 0);
}

/** Selects all of the table, which is how it is taken away. */
export const selectTable = (tr, table) => tr.setSelection(CellSelection.create(
  tr.doc,
  cellPos(table, 0, 0),
  cellPos(table, rowCount(table) - 1, columnCount(table) - 1),
));

/** Dispatches `change(tr)` as one step of undo, and shows the cursor. */
export function run(editor, change) {
  const { view, state } = editor;
  const tr = closeHistory(state.tr);
  change(tr);
  view.dispatch(tr.scrollIntoView());
  return true;
}
