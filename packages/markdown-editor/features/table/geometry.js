/** Where the controls of a table are, measured from the layer they lie in. */

/** How far around a table the pointer still belongs to it. */
const REACH = {
  left: 14, top: 14, right: 22, bottom: 22,
};
/** The bars fit in the space between two blocks. */
const BAR = 12;
const GAP = 2;

const isInside = (box, { x, y }, reach) => (
  x >= box.left - reach.left && x <= box.right + reach.right
  && y >= box.top - reach.top && y <= box.bottom + reach.bottom
);

const NONE = {
  left: 0, top: 0, right: 0, bottom: 0,
};

/** The box of the table at `point`, with its margins; one the point is in goes first. */
export function boxAt(root, point) {
  const boxes = Array.from(root.querySelectorAll('.rn-md-table'));
  const at = reach => boxes.find(box => isInside(box.getBoundingClientRect(), point, reach));
  return at(NONE) || at(REACH) || null;
}

const rowsOf = box => Array.from(box.querySelector('tbody').children);

/** The index of the one of `elements` at `value`, or of the nearest. */
function nearest(elements, value, end) {
  const found = elements.findIndex(element => value < element.getBoundingClientRect()[end]);
  return found < 0 ? elements.length - 1 : found;
}

/** The row and the column at `point`. */
export function cellAtPoint(box, { x, y }) {
  const rows = rowsOf(box);
  return {
    row: nearest(rows, y, 'bottom'),
    column: nearest(Array.from(rows[0].children), x, 'right'),
  };
}

const px = values => Object.keys(values).reduce((style, name) => ({
  ...style, [name]: `${Math.round(values[name] * 10) / 10}px`,
}), {});

/**
 * The styles of the controls for the cell at `row` and `column`, null for what
 * has no place: a wide table scrolls, and what is out of sight has no handle.
 */
export function measure(box, layer, row, column) {
  const rows = rowsOf(box);
  const outer = box.getBoundingClientRect();
  const origin = layer.getBoundingClientRect();
  const line = rows[row].getBoundingClientRect();
  const cell = rows[0].children[column].getBoundingClientRect();
  const x = value => value - origin.left;
  const y = value => value - origin.top;
  const left = Math.max(cell.left, outer.left);
  const right = Math.min(cell.right, outer.right);
  const isSeen = right - left >= 24;
  // What the text area has scrolled out of sight, in a form with a set height.
  const area = box.closest('.markdown-editor__surface').getBoundingClientRect();
  const isInArea = value => value >= area.top && value <= area.bottom;
  const middle = (line.top + line.bottom) / 2;
  const isAtEnd = rows[0].lastElementChild.getBoundingClientRect().right <= outer.right + 1;

  return {
    row: isInArea(middle)
      ? px({ left: x(outer.left), top: y(middle), height: line.height }) : null,
    column: isSeen && isInArea(outer.top) ? px({ left: x((left + right) / 2), top: y(outer.top) }) : null,
    rowMark: px({
      left: x(outer.left), top: y(line.top), width: outer.width, height: line.height,
    }),
    columnMark: isSeen ? px({
      left: x(left), top: y(outer.top), width: right - left, height: outer.height,
    }) : null,
    addRow: row === rows.length - 1 ? px({
      left: x(outer.left), top: y(outer.bottom) + GAP, width: outer.width, height: BAR,
    }) : null,
    addColumn: isAtEnd && column === rows[0].children.length - 1 ? px({
      // A table as wide as the page has its bar over the line, not outside.
      left: Math.min(x(outer.right) + GAP, origin.width - BAR),
      top: y(outer.top),
      width: BAR,
      height: outer.height,
    }) : null,
  };
}
