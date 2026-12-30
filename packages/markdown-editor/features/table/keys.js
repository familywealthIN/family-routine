/**
 * The keys in a table. Tab goes from cell to cell and Enter down the column,
 * and both add a row at the end. Nothing here splits a cell or joins two:
 * markdown has one line for each row.
 */
import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { Mapping } from '@tiptap/pm/transform';
import {
  clearSelection, columns, deleteTable, rows, run, selectTable, setCaret,
} from './commands';
import {
  cellAt, cellPos, columnCount, currentTable, isEmptyCell, isEmptyRow, isEmptyTable, isTable,
  rowCount, selectedRect, tableAt,
} from './grid';
import { growPast, moveOut } from './leaving';

const areCells = selection => selection instanceof CellSelection;

/** Moves the cursor only, which is nothing to undo. */
const moveTo = (view, table, row, column) => {
  view.dispatch(setCaret(view.state.tr, table, row, column).scrollIntoView());
  return true;
};

const addRowBelow = (editor, table, column) => run(editor, tr => (
  rows.insert(tr, { ...table, column }, rowCount(table))
));

function goToCell(editor, table, by) {
  const width = columnCount(table);
  const index = Math.max(0, table.row * width + table.column + by);
  if (index >= rowCount(table) * width) return addRowBelow(editor, table, 0);
  return moveTo(editor.view, table, Math.floor(index / width), index % width);
}

/** Goes on below the table, in the empty line there or in a new one. */
function writeBelow(tr, { pos }) {
  const end = pos + tr.doc.nodeAt(pos).nodeSize;
  const { nodeAfter } = tr.doc.resolve(end);
  const { paragraph } = tr.doc.type.schema.nodes;
  const isBlank = nodeAfter && nodeAfter.type === paragraph && !nodeAfter.childCount;
  if (!isBlank) tr.insert(end, paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, end + 1));
}

/**
 * Enter goes to the cell below, and from the last row to a new one. In a last
 * row that is still empty it means the table is done, as it does in a list:
 * the row goes, unless nothing has been written in the table at all.
 */
function enter(editor, table) {
  const { node, row, column } = table;
  if (areCells(editor.state.selection)) return moveTo(editor.view, table, row, column);
  if (row < rowCount(table) - 1) return moveTo(editor.view, table, row + 1, column);
  if (!isEmptyRow(node.child(row))) return addRowBelow(editor, table, column);
  return run(editor, (tr) => {
    if (!isEmptyTable(node)) rows.remove(tr, table);
    writeBelow(tr, table);
  });
}

/**
 * Selected cells are emptied. Whole rows and columns that are empty already
 * go, and so does the table when all of it is selected.
 */
function removeCells(editor, table) {
  const rect = selectedRect(editor.state.selection);
  const { top, bottom, left, right } = rect;
  const height = bottom - top + 1;
  const width = right - left + 1;
  const isFullWidth = width === columnCount(table);
  const isFullHeight = height === rowCount(table);
  let isBlank = true;
  editor.state.selection.forEachCell((cell) => { isBlank = isBlank && isEmptyCell(cell); });

  return run(editor, (tr) => {
    if (isFullWidth && isFullHeight) deleteTable(tr, table);
    else if (isBlank && isFullWidth) rows.remove(tr, table, top, height);
    else if (isBlank && isFullHeight) columns.remove(tr, table, left, width);
    else clearSelection(tr, table, rect);
  });
}

/** At the start of a cell there is nothing to join, only an empty row to remove. */
function backspace(editor, table) {
  const { selection } = editor.state;
  if (areCells(selection)) return removeCells(editor, table);
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  if (selection.$from.parentOffset) return false;

  const { node, row, column } = table;
  if (isEmptyTable(node) && (!row || rowCount(table) === 1)) {
    return run(editor, tr => deleteTable(tr, table));
  }
  if (!row || !isEmptyRow(node.child(row))) return true;
  return run(editor, (tr) => {
    rows.remove(tr, table);
    setCaret(tr, table, row - 1, column);
  });
}

function forwardDelete(editor, table) {
  const { selection } = editor.state;
  if (areCells(selection)) return removeCells(editor, table);
  return selection instanceof TextSelection && selection.empty
    && selection.$from.pos === selection.$from.end();
}

/** First the text of the cell, then all cells; the rest is for others. */
function selectAll({ state, view }, table) {
  const { selection, tr } = state;
  if (areCells(selection)) {
    if (selection.isRowSelection() && selection.isColSelection()) return false;
    view.dispatch(selectTable(tr, table));
    return true;
  }
  const { $from, $to } = selection;
  const isWhole = $from.pos === $from.start() && $to.pos === $to.end();
  view.dispatch(isWhole
    ? selectTable(tr, table)
    : tr.setSelection(TextSelection.create(tr.doc, $from.start(), $from.end())));
  return true;
}

/** With cells selected, an arrow leaves the cursor in the last one of them. */
const arrow = key => ({ state, view }, table) => (
  areCells(state.selection)
    ? moveTo(view, table, table.row, table.column)
    : moveOut(view, table, key)
);

/** The selection of cells grows by the table's plugin, up to the edge of the table. */
const extend = (down, right) => ({ state }, table) => {
  if (!areCells(state.selection)) return false;
  const row = table.row + down;
  const column = table.column + right;
  return row < 0 || row >= rowCount(table) || column < 0 || column >= columnCount(table);
};

const onlyCells = act => (editor, table) => areCells(editor.state.selection) && act(editor, table);

const KEYS = {
  Tab: (editor, table) => goToCell(editor, table, 1),
  'Shift-Tab': (editor, table) => goToCell(editor, table, -1),
  Enter: enter,
  // As from a block of code.
  'Mod-Enter': (editor, table) => run(editor, tr => writeBelow(tr, table)),
  // In text it breaks the line, which the core does. Several cells have none.
  'Shift-Enter': onlyCells(() => true),
  Escape: onlyCells(({ view }, table) => moveTo(view, table, table.row, table.column)),
  Backspace: backspace,
  'Mod-Backspace': backspace,
  'Alt-Backspace': backspace,
  'Shift-Backspace': backspace,
  Delete: forwardDelete,
  'Mod-Delete': forwardDelete,
  'Alt-Delete': forwardDelete,
  'Mod-a': selectAll,
  ArrowUp: arrow('up'),
  ArrowDown: arrow('down'),
  ArrowLeft: arrow('left'),
  ArrowRight: arrow('right'),
  'Shift-ArrowUp': extend(-1, 0),
  'Shift-ArrowDown': extend(1, 0),
  'Shift-ArrowLeft': extend(0, -1),
  'Shift-ArrowRight': extend(0, 1),
};

/** The keys that take a selection from the text around a table past it. */
const PAST = {
  'Shift-ArrowUp': -1, 'Shift-ArrowLeft': -1, 'Shift-ArrowDown': 1, 'Shift-ArrowRight': 1,
};

/** Typing over selected cells: they are emptied, and the first has the text. */
function typeOver(view, from, to, text) {
  const { selection, tr } = view.state;
  if (!areCells(selection)) return false;
  clearSelection(tr, currentTable(view.state), selectedRect(selection)).insertText(text);
  view.dispatch(tr.scrollIntoView());
  return true;
}

/**
 * Text selected from the start of a table to somewhere below it is deleted,
 * cut or typed over: the table goes with it. What would be left is a table of
 * one cell, with the rest of the text in it.
 */
function unwrapLeftover(transactions, { selection }, { doc, tr }) {
  const table = selection instanceof TextSelection && tableAt(selection.$from);
  if (!table || selection.from !== cellPos(table, 0, 0) + 2) return null;
  const end = table.pos + table.node.nodeSize;
  if (selection.to <= end) return null;

  const mapping = new Mapping();
  transactions.forEach(each => mapping.appendMapping(each.mapping));
  const start = mapping.mapResult(table.pos);
  if (start.deletedAfter || !mapping.mapResult(end).deletedBefore) return null;
  const left = doc.nodeAt(start.pos);
  if (!isTable(left) || left.childCount > 1 || left.firstChild.childCount > 1) return null;
  const $text = doc.resolve(cellPos({ node: left, pos: start.pos }, 0, 0) + 2);
  return tr.lift($text.blockRange(), doc.resolve(start.pos).depth);
}

export const TableKeys = Extension.create({
  name: 'tableKeys',
  // After the menus, before the keys of blocks, lists and toggles.
  priority: 1300,

  addKeyboardShortcuts() {
    const { editor } = this;
    return Object.keys(KEYS).reduce((keys, key) => ({
      ...keys,
      [key]: () => {
        const table = currentTable(editor.state);
        if (table) return KEYS[key](editor, table);
        return key in PAST && growPast(editor.view, PAST[key]);
      },
    }), {});
  },

  addProseMirrorPlugins: () => [new Plugin({
    props: { handleTextInput: typeOver },
    appendTransaction: unwrapLeftover,
  })],
});
