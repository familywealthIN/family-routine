/**
 * Tables, stored as GitHub's pipe tables: the first row is the header, columns
 * may be aligned, and a cell holds one line of formatted text in which `<br>`
 * is a line break.
 */
import { TableClipboard } from './clipboard';
import { createTable, putTable } from './commands';
import { TableKeys } from './keys';
import { handlers, tokens, writers } from './markdown';
import { nodes } from './nodes';
import TableControls from './TableControls.vue';
import { TableTyping } from './typing';
import view from './view';

export default {
  ...view,
  tokens,
  handlers,
  nodes: writers,
  extensions: () => [...nodes, TableTyping, TableKeys, TableClipboard],

  ui: [TableControls],

  /** No hint in a cell: nothing but text goes there. */
  placeholder: ({ editor, pos }) => {
    const { tableRole } = editor.state.doc.resolve(pos).parent.type.spec;
    return /cell/.test(tableRole || '') ? ' ' : '';
  },

  blocks: [
    {
      id: 'table',
      title: 'Table',
      hint: 'Rows and columns',
      icon: 'table_chart',
      keywords: ['grid', 'rows', 'columns', 'cells', 'spreadsheet'],
      markdown: '| a | b |',
      group: 'Advanced',
      order: 80,
      command: chain => chain.command(({ tr }) => (
        !!putTable(tr, createTable(tr.doc.type.schema, 3, 3))
      )),
    },
  ],
};
