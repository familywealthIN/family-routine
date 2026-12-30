/**
 * The table's nodes, cut down to what markdown can hold: one line of text in
 * each cell, no merged cells and no widths of its own. prosemirror-tables does
 * the selecting of cells.
 */
import {
  Table, TableCell, TableHeader, TableRow,
} from '@tiptap/extension-table';
import { Plugin } from '@tiptap/pm/state';

/** What markdown can say; a page may also have `justify` or `start`. */
const alignOf = ({ attrs: { align } }) => (/^(left|center|right)$/.test(align) ? align : null);

/** The attributes `cell` has to have in `column` of a table with `header`. */
function wrongAttrs(cell, header, column) {
  const align = alignOf(header.maybeChild(column) || cell);
  const { colspan, rowspan, colwidth } = cell.attrs;
  const isRight = colspan === 1 && rowspan === 1 && !colwidth && cell.attrs.align === align;
  return isRight ? null : { align };
}

/** Tables found to be in order. Nodes never change, so once is enough. */
const tidy = new WeakSet();

/**
 * Puts right what an edit left: the first row is the header and no other is,
 * all of a column is aligned as its header, and every cell is on its own.
 */
function tidyTable(tr, table, start) {
  const { tableCell, tableHeader } = table.type.schema.nodes;
  const header = table.firstChild;
  table.forEach((row, rowOffset, rowIndex) => {
    const type = rowIndex ? tableCell : tableHeader;
    row.forEach((cell, offset, column) => {
      const attrs = wrongAttrs(cell, header, column);
      if (!attrs && cell.type === type) return;
      tr.setNodeMarkup(start + rowOffset + 1 + offset, type, attrs || cell.attrs);
    });
  });
}

const tidyTables = () => new Plugin({
  appendTransaction(transactions, oldState, { doc, tr }) {
    if (!transactions.some(({ docChanged }) => docChanged)) return null;
    doc.descendants((node, pos) => {
      if (node.type.spec.tableRole !== 'table') return !node.isTextblock;
      if (!tidy.has(node)) {
        const before = tr.steps.length;
        tidyTable(tr, node, pos + 1);
        if (tr.steps.length === before) tidy.add(node);
      }
      return false;
    });
    return tr.docChanged ? tr : null;
  },
});

const MarkdownTable = Table.extend({
  /** The same box and table as in the view, see view.js. */
  renderHTML: () => ['div', { class: 'rn-md-table' }, ['table', ['tbody', 0]]],

  // All keys are in keys.js.
  addKeyboardShortcuts: () => ({}),

  addProseMirrorPlugins() {
    // After the one of prosemirror-tables, which fills up short rows.
    return [...this.parent(), tidyTables()];
  },
}).configure({ View: null });

/** `content` is what makes a table fit in markdown. */
const holdsText = extension => extension.extend({ content: 'paragraph' });

export const nodes = [MarkdownTable, TableRow, holdsText(TableHeader), holdsText(TableCell)];
