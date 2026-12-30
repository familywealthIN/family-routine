/**
 * Tables typed as markdown. `|a|b|` and Enter makes a table with that header.
 * Whoever goes on writing the source gets what it says: a row of dashes sets
 * the alignments, and `|c|d|` in the first cell of an empty row fills it.
 */
import { Extension } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { canHoldBlocks } from '../../core/blocks';
import {
  columns, putTable, rows, run, setCaret, tableOf,
} from './commands';
import {
  columnCount, currentTable, isEmptyCell, rowCount,
} from './grid';

const isCode = node => node.marks.some(mark => mark.type.name === 'code');

const trimmed = (nodes) => {
  const cut = (list, index, pattern) => {
    const node = list[index];
    if (!node || !node.isText || isCode(node)) return list;
    const text = node.text.replace(pattern, '');
    return [...list.slice(0, index), ...(text ? [node.type.schema.text(text, node.marks)] : []),
      ...list.slice(index + 1)];
  };
  const started = cut(nodes, 0, /^\s+/);
  return Fragment.from(cut(started, started.length - 1, /\s+$/));
};

/** Stands for `\|`, a pipe that is text, while a line is split at the others. */
const ESCAPED = '\u0000';

/** The cells of a line `|a|b|`, or null when it is not one. */
function cellsOf(line) {
  const text = line.textContent.trim();
  if (!/^\|.*[^\\]\|$/.test(text)) return null;
  const cells = [[]];
  let hasBreak = false;
  line.forEach((node) => {
    hasBreak = hasBreak || node.type.name === 'hardBreak';
    if (!node.isText || isCode(node)) {
      cells[cells.length - 1].push(node);
      return;
    }
    node.text.replace(/\\\|/g, ESCAPED).split('|').forEach((part, index) => {
      if (index) cells.push([]);
      const plain = part.split(ESCAPED).join('|');
      if (plain) cells[cells.length - 1].push(node.type.schema.text(plain, node.marks));
    });
  });
  // The first and the last are what is outside the pipes.
  return hasBreak ? null : cells.slice(1, -1).map(trimmed);
}

const hasText = cells => cells.some(cell => cell.size);

/** The line of `selection` when the cursor is at its end. */
const lineBefore = ({ $from, empty }) => (
  empty && $from.parent.type.name === 'paragraph' && $from.pos === $from.end() ? $from.parent : null
);

function makeTable(editor) {
  const { selection, schema } = editor.state;
  const line = lineBefore(selection);
  const cells = line && canHoldBlocks(selection.$from) && cellsOf(line);
  if (!cells || cells.length < 2 || !hasText(cells)) return false;
  const { $from } = selection;
  const index = $from.index(-1);
  if (!$from.node(-1).canReplaceWith(index, index + 1, schema.nodes.table)) return false;
  return run(editor, (tr) => {
    const pos = $from.before();
    putTable(tr, tableOf(schema, [cells, []]));
    setCaret(tr, { pos }, 1, 0);
  });
}

/** Phones make one long dash of two short ones. */
const RULE = /^(:?)[-–—]+(:?)$/;

function readRule(cells) {
  const matches = cells.map(cell => RULE.exec(cell.textBetween(0, cell.size)));
  if (!matches.every(Boolean)) return null;
  return matches.map(([, left, right]) => {
    if (left && right) return 'center';
    if (right) return 'right';
    return left ? 'left' : null;
  });
}

/** Source typed in the first cell of a row that has nothing else in it. */
function readRow(editor, table) {
  const { row, column, node } = table;
  const line = lineBefore(editor.state.selection);
  const cells = line && !column && cellsOf(line);
  if (!cells || cells.length !== columnCount(table)) return false;
  if (!node.child(row).children.slice(1).every(isEmptyCell)) return false;

  const aligns = row === 1 && readRule(cells);
  return run(editor, (tr) => {
    const start = tr.selection.$from.start();
    tr.delete(start, start + line.content.size);
    if (aligns) {
      const now = { node: tr.doc.nodeAt(table.pos), pos: table.pos };
      aligns.forEach((align, index) => columns.align(tr, { ...now, column: index }, align));
      return;
    }
    let pos = start;
    cells.forEach((cell) => {
      tr.insert(pos, cell);
      // On to the next cell: out of the paragraph and the cell, and in again.
      pos += cell.size + 4;
    });
    const filled = { ...table, node: tr.doc.nodeAt(table.pos), column: 0 };
    if (row === rowCount(table) - 1) rows.insert(tr, filled, row + 1);
    else setCaret(tr, table, row + 1, 0);
  });
}

export const TableTyping = Extension.create({
  name: 'tableTyping',
  // Just before the keys of the table.
  priority: 1310,

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => {
        const table = currentTable(editor.state);
        return table ? readRow(editor, table) : makeTable(editor);
      },
    };
  },
});

