/** Moving the cursor between cells by the arrow keys, and out of the table. */
import { GapCursor } from '@tiptap/pm/gapcursor';
import { Selection, TextSelection } from '@tiptap/pm/state';
import {
  cellPos, columnCount, rowCount, tableAt,
} from './grid';

/** The place in the textblock of `line` right above or below the cursor. */
function sameColumn(view, line) {
  const { left } = view.coordsAtPos(view.state.selection.head);
  const { top, bottom } = view.coordsAtPos(line.from);
  const found = view.posAtCoords({ left, top: (top + bottom) / 2 });
  const isThere = found && view.state.doc.resolve(found.pos).sameParent(line.$from);
  return isThere ? TextSelection.create(view.state.doc, found.pos) : line;
}

/** Whether the block of `selection` is on the page, not in a closed toggle. */
function isShown(view, { $from }) {
  const element = $from.depth && view.nodeDOM($from.before());
  return !element || !element.checkVisibility || element.checkVisibility();
}

/** The next place for a cursor that can be seen, before (-1) or after (1) `pos`. */
function findShown(view, pos, side) {
  const { doc } = view.state;
  let found = Selection.findFrom(doc.resolve(pos), side);
  while (found && !isShown(view, found)) {
    const { $from } = found;
    found = Selection.findFrom(doc.resolve(side < 0 ? $from.before() : $from.after()), side);
  }
  return found;
}

/**
 * Where the cursor goes from the edge of a table. With no line of text there,
 * that is the gap beside the table, where typing makes one: whatever is around
 * the table, there is a way to write above and below it.
 */
export function placeBeside(view, { node, pos }, side) {
  const $edge = view.state.doc.resolve(side < 0 ? pos : pos + node.nodeSize);
  const isAlone = side < 0 ? !$edge.nodeBefore : !$edge.nodeAfter;
  if (isAlone || GapCursor.valid($edge)) return new GapCursor($edge);
  return findShown(view, $edge.pos, side) || new GapCursor($edge);
}

const isVertical = key => key === 'up' || key === 'down';

/** An arrow key at the edge of the text of a cell; elsewhere it is as ever. */
export function moveOut(view, table, key) {
  const { doc, selection, tr } = view.state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  if (!view.endOfTextblock(key)) return false;

  const side = key === 'up' || key === 'left' ? -1 : 1;
  const width = columnCount(table);
  const index = table.row * width + table.column + side * (isVertical(key) ? width : 1);
  const isInside = index >= 0 && index < rowCount(table) * width;
  const target = isInside
    ? Selection.near(doc.resolve(
      cellPos(table, Math.floor(index / width), index % width) + (side < 0
        ? table.node.child(Math.floor(index / width)).child(index % width).nodeSize : 0),
    ), side)
    : placeBeside(view, table, side);
  const isLine = isVertical(key) && target instanceof TextSelection;
  view.dispatch(tr.setSelection(isLine ? sameColumn(view, target) : target).scrollIntoView());
  return true;
}

/**
 * Text selected with Shift and the arrows, from outside a table into it: the
 * table is taken as a whole. Its plugin would select cells from here on, and
 * drop the text the selection started with.
 */
export function growPast(view, side) {
  const { doc, selection, tr } = view.state;
  if (!(selection instanceof TextSelection)) return false;
  const { $anchor, $head } = selection;
  const table = tableAt($head);
  const start = tableAt($anchor);
  if (!table || (start && start.pos === table.pos)) return false;

  const end = table.pos + table.node.nodeSize;
  const next = Selection.findFrom(doc.resolve(side < 0 ? table.pos : end), side, true)
    // No text further on: up to the edge of the table itself.
    || Selection.findFrom(doc.resolve(side < 0 ? table.pos : end), -side, true);
  const head = side < 0 ? next.$to : next.$from;
  view.dispatch(tr.setSelection(TextSelection.between($anchor, head)).scrollIntoView());
  return true;
}
