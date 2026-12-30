/** What the menus of a row and of a column offer. */
import { columns, deleteTable, rows } from './commands';

/**
 * `at` is the row or column, `size` how many there are, and `first` where they
 * can be moved from: the header row stays on top, as markdown needs one.
 */
const sharedItems = (axis, at, size, first, words) => [
  {
    id: 'insert-before', title: `Insert ${words.before}`, icon: words.insertIcons[0], change: (tr, table) => axis.insert(tr, table, at),
  },
  {
    id: 'insert-after', title: `Insert ${words.after}`, icon: words.insertIcons[1], change: (tr, table) => axis.insert(tr, table, at + 1),
  },
  {
    id: 'move-before', title: `Move ${words.up}`, icon: words.moveIcons[0], disabled: at <= first, change: (tr, table) => axis.move(tr, table, -1),
  },
  {
    id: 'move-after', title: `Move ${words.down}`, icon: words.moveIcons[1], disabled: at < first || at >= size - 1, change: (tr, table) => axis.move(tr, table, 1),
  },
  { id: 'duplicate', title: 'Duplicate', icon: 'control_point_duplicate', change: axis.duplicate },
  { id: 'clear', title: 'Clear', icon: 'clear', change: axis.clear },
  {
    id: 'delete', title: `Delete ${words.name}`, icon: 'delete_outline', danger: true, change: (tr, table) => axis.remove(tr, table),
  },
].map(item => ({ ...item, group: words.group }));

const ROW = {
  name: 'row',
  group: 'Row',
  before: 'above',
  after: 'below',
  up: 'up',
  down: 'down',
  insertIcons: ['border_top', 'border_bottom'],
  moveIcons: ['arrow_upward', 'arrow_downward'],
};

const COLUMN = {
  name: 'column',
  group: 'Column',
  before: 'left',
  after: 'right',
  up: 'left',
  down: 'right',
  insertIcons: ['border_left', 'border_right'],
  moveIcons: ['arrow_back', 'arrow_forward'],
};

const alignItems = (align) => {
  const isActive = side => (align || 'left') === side;
  return ['left', 'center', 'right'].map(side => ({
    id: `align-${side}`,
    title: `Align ${side}`,
    icon: `format_align_${side}`,
    group: 'Text',
    active: isActive(side),
    // Left is how a column is without saying so.
    change: (tr, table) => (
      isActive(side) ? tr : columns.align(tr, table, side === 'left' ? null : side)
    ),
  }));
};

const DELETE_TABLE = {
  id: 'delete-table', title: 'Delete table', icon: 'delete_outline', group: 'Table', danger: true, change: deleteTable,
};

/** `kind` is 'row' or 'column'; `change(tr, table)` does what an item says. */
export function itemsFor(kind, table) {
  if (kind === 'row') {
    return [...sharedItems(rows, table.row, rows.count(table), 1, ROW), DELETE_TABLE];
  }
  const { align } = table.node.firstChild.child(table.column).attrs;
  return [
    ...sharedItems(columns, table.column, columns.count(table), 0, COLUMN),
    ...alignItems(align),
    DELETE_TABLE,
  ];
}
