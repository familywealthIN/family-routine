/**
 * Finding one's way in a table. Every row has as many cells and no cell is
 * merged, so a place is a row and a column, counted from 0.
 *
 * A `table` here is `{ node, pos }`, or what `tableAt` returns.
 */
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';

export const isTable = node => !!node && node.type.spec.tableRole === 'table';

/** The table around `$pos` and the cell in it: `{ node, pos, row, column }`. */
export function tableAt($pos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (isTable($pos.node(depth))) {
      return {
        node: $pos.node(depth),
        pos: $pos.before(depth),
        row: Math.min($pos.index(depth), $pos.node(depth).childCount - 1),
        column: $pos.depth > depth ? $pos.index(depth + 1) : 0,
      };
    }
  }
  return null;
}

/** The table that has the cursor, or the last of the selected cells. */
export function currentTable({ selection }) {
  if (selection instanceof CellSelection) return tableAt(selection.$headCell);
  // A picture in the text, say. Blocks have a selection of their own.
  const isInText = selection instanceof TextSelection || selection instanceof NodeSelection;
  const { $from, $to } = selection;
  return isInText && $from.parent.isTextblock && $from.sameParent($to) ? tableAt($from) : null;
}

export const rowCount = ({ node }) => node.childCount;
export const columnCount = ({ node }) => node.firstChild.childCount;

/** Where the child of `parent` at `index` starts, or its end past the last. */
function childPos(parent, start, index) {
  let pos = start;
  for (let i = 0; i < index; i += 1) pos += parent.child(i).nodeSize;
  return pos;
}

export const rowPos = ({ node, pos }, row) => childPos(node, pos + 1, row);

export const cellPos = (table, row, column) => childPos(
  table.node.child(row), rowPos(table, row) + 1, column,
);

export const cellAt = ({ node }, row, column) => node.child(row).child(column);

export const isEmptyCell = cell => !cell.firstChild.childCount;
export const isEmptyRow = row => row.children.every(isEmptyCell);
export const isEmptyTable = table => table.children.every(isEmptyRow);

/** The selected cells: `{ top, bottom, left, right }`, all of them included. */
export function selectedRect({ $anchorCell, $headCell }) {
  const [a, b] = [$anchorCell, $headCell].map($cell => tableAt($cell));
  return {
    top: Math.min(a.row, b.row),
    bottom: Math.max(a.row, b.row),
    left: Math.min(a.column, b.column),
    right: Math.max(a.column, b.column),
  };
}
