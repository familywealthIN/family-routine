/**
 * Copying and pasting cells. As text they are what spreadsheets write, as HTML
 * a table. What is pasted into cells fills them from the cursor on, and the
 * table grows to hold it.
 */
import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { canHoldBlocks } from '../../core/blocks';
import {
  deleteTable, fillCells, setCaret, tableOf,
} from './commands';
import {
  cellAt, cellPos, columnCount, currentTable, rowCount, selectedRect, tableAt,
} from './grid';
import { flattenTables } from './pastedTables';
import { looksLikeSheet, readSheet, writeSheet } from './sheetText';

const role = node => node.type.spec.tableRole || '';
const childrenOf = (parent) => {
  const nodes = [];
  parent.forEach(node => nodes.push(node));
  return nodes;
};

/** The rows of inline content in `slice`, or null when it is not only cells. */
function gridOf({ content }) {
  let nodes = childrenOf(content);
  if (nodes.length === 1 && role(nodes[0]) === 'table') nodes = childrenOf(nodes[0]);
  if (!nodes.length) return null;
  if (nodes.every(node => /cell/.test(role(node)))) return [nodes.map(cell => cell.firstChild.content)];
  if (!nodes.every(node => role(node) === 'row')) return null;
  return nodes.map(row => childrenOf(row).map(cell => cell.firstChild.content));
}

/** `text` as the content of a cell. */
function inlineOf(schema, text) {
  return Fragment.from(text.split('\n').reduce((nodes, line, index) => {
    if (index) nodes.push(schema.nodes.hardBreak.create());
    if (line) nodes.push(schema.text(line));
    return nodes;
  }, []));
}

const gridOfText = (schema, rows) => rows.map(cells => cells.map(text => inlineOf(schema, text)));

const leafText = ({ type, attrs }) => (
  type.name === 'hardBreak' ? '\n' : attrs.alt || attrs.src || ''
);

const textOf = content => content.textBetween(0, content.size, '\n', leafText);

function copiedText(slice, view) {
  if (!(view.state.selection instanceof CellSelection)) return '';
  const grid = gridOf(slice);
  // One cell is a piece of text like any other.
  return grid && (grid.length > 1 || grid[0].length > 1)
    ? writeSheet(grid.map(cells => cells.map(textOf))) : '';
}

const isSingle = grid => grid.length === 1 && grid[0].length === 1;

/**
 * Outside a table, a few cells are a table and one is its text. The header,
 * the alignments and short rows are put right when it is in the document.
 */
function standAlone(slice, view) {
  const { schema, selection } = view.state;
  const grid = gridOf(slice);
  if (!grid || tableAt(selection.$from)) return slice;
  if (isSingle(grid)) return new Slice(grid[0][0], 0, 0);
  const { table, tableRow } = schema.nodes;
  let { content } = slice;
  if (/cell/.test(role(content.firstChild))) content = Fragment.from(tableRow.create(null, content));
  if (role(content.firstChild) === 'row') content = Fragment.from(table.create(null, content));
  return new Slice(content, 0, 0);
}

const sliceOfSheet = (schema, rows) => (
  new Slice(Fragment.from(tableOf(schema, gridOfText(schema, rows))), 0, 0)
);

/** Text without HTML: cells of a spreadsheet, or lines for a cell. */
function readText(text, $context, isPlain, view) {
  const { schema } = view.state;
  if (tableAt($context)) {
    if (/\t/.test(text)) return sliceOfSheet(schema, readSheet(text));
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    return /\n/.test(lines) ? new Slice(inlineOf(schema, lines), 0, 0) : null;
  }
  if (isPlain || !canHoldBlocks($context)) return null;
  const rows = readSheet(text);
  return looksLikeSheet(rows) ? sliceOfSheet(schema, rows) : null;
}

/** The lines of text in `content`, as there are no blocks in a cell. */
function linesOf(schema, content) {
  return childrenOf(content).reduce((lines, node) => {
    if (node.type.spec.code) return [...lines, inlineOf(schema, node.textContent)];
    if (node.isTextblock) return [...lines, node.content];
    if (node.isLeaf) return node.attrs.src ? [...lines, inlineOf(schema, node.attrs.src)] : lines;
    return [...lines, ...linesOf(schema, node.content)];
  }, []).filter(line => line.size);
}

function flatten(schema, content) {
  if (content.firstChild && content.firstChild.isInline) return content;
  return linesOf(schema, content).reduce((all, line, index) => (
    (index ? all.addToEnd(schema.nodes.hardBreak.create()) : all).append(line)
  ), Fragment.empty);
}

/** What fits in a line goes in as it does anywhere else. */
const isLine = ({ content, openStart, openEnd }) => {
  const { firstChild } = content;
  return !firstChild || firstChild.isInline || (content.childCount === 1 && firstChild.isTextblock
    && !firstChild.type.spec.code && openStart > 0 && openEnd > 0);
};

/** `content` in every one of the selected cells. */
function fillSelection(tr, table, { top, bottom, left, right }, content) {
  const { paragraph } = tr.doc.type.schema.nodes;
  for (let row = bottom; row >= top; row -= 1) {
    for (let column = right; column >= left; column -= 1) {
      const start = cellPos(table, row, column) + 1;
      const end = start + cellAt(table, row, column).firstChild.nodeSize;
      tr.replaceWith(start, end, paragraph.create(null, content));
    }
  }
  return setCaret(tr, table, bottom, right);
}

/**
 * The cells in what is pasted into a cell. ProseMirror wraps blocks in cells
 * to make them fit there, so without a table in the HTML these are not cells.
 */
function pastedGrid(slice, { clipboardData }) {
  const html = clipboardData ? clipboardData.getData('text/html') : '';
  const isTable = slice.content.childCount && role(slice.content.firstChild) === 'table';
  return isTable || /<table/i.test(html) ? gridOf(slice) : null;
}

function pasteInCells(view, event, slice) {
  const table = currentTable(view.state);
  if (!table) return false;
  const { schema, selection, tr } = view.state;
  const rect = selection instanceof CellSelection ? selectedRect(selection) : null;
  const grid = pastedGrid(slice, event);

  if (grid && !isSingle(grid)) {
    fillCells(tr, rect ? { ...table, row: rect.top, column: rect.left } : table, grid);
  } else {
    if (!grid && !rect && isLine(slice)) return false;
    const content = grid ? grid[0][0] : flatten(schema, slice.content);
    if (rect) fillSelection(tr, table, rect, content);
    else tr.replaceSelection(new Slice(content, 0, 0));
  }
  view.dispatch(closeHistory(tr).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
  return true;
}

/** A table that is cut as a whole goes, where cells leave empty ones behind. */
function removeCutTable(transactions, { selection }, { doc, tr }) {
  if (!transactions.some(each => each.getMeta('uiEvent') === 'cut')) return null;
  if (!(selection instanceof CellSelection)) return null;
  const { bottom, right, top, left } = selectedRect(selection);
  const { node, pos } = tableAt(selection.$anchorCell);
  const isAll = !top && !left && bottom === rowCount({ node }) - 1 && right === columnCount({ node }) - 1;
  const table = doc.nodeAt(pos);
  return isAll && table && role(table) === 'table' ? deleteTable(tr, { node: table, pos }) : null;
}

export const TableClipboard = Extension.create({
  name: 'tableClipboard',
  // Before others that read tables, after those that take files and addresses.
  priority: 1300,

  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        clipboardTextSerializer: copiedText,
        clipboardTextParser: readText,
        transformPastedHTML: flattenTables,
        transformPasted: standAlone,
        handlePaste: pasteInCells,
      },
      appendTransaction: removeCutTable,
    }),
  ],
});
