/** Tables as GitHub writes them: `| a | b |`, with the header row first. */
const ALIGN = /text-align:\s*(left|center|right)/;
const RULES = {
  none: '---', left: ':---', center: ':---:', right: '---:',
};

const ignored = { ignore: true };

export const tokens = {
  table: { block: 'table' },
  thead: ignored,
  tbody: ignored,
  tr: { block: 'tableRow' },
};

/** A cell is a paragraph to the editor, so that writing in it is as usual. */
const openCell = name => (state, token) => {
  const align = ALIGN.exec(token.attrGet('style') || '');
  state.openNode(state.schema.nodes[name], { align: align && align[1] });
  state.openNode(state.schema.nodes.paragraph);
};

const closeCell = (state) => {
  state.closeNode();
  state.closeNode();
};

export const handlers = {
  th_open: openCell('tableHeader'),
  th_close: closeCell,
  td_open: openCell('tableCell'),
  td_close: closeCell,
};

function writeRow(state, count, writeCell) {
  state.write('|');
  for (let column = 0; column < count; column += 1) {
    state.out += ' ';
    writeCell(column);
    state.out += ' |';
  }
}

export const writers = {
  table(state, table) {
    const header = table.firstChild;
    table.forEach((row, offset, index) => {
      if (index) state.write('\n');
      writeRow(state, header.childCount, (column) => {
        const cell = row.maybeChild(column);
        if (cell) state.renderText(cell.firstChild, { cell: true });
      });
      if (index) return;
      state.write('\n');
      writeRow(state, header.childCount, (column) => {
        state.out += RULES[header.child(column).attrs.align || 'none'];
      });
    });
    state.closeBlock(table);
  },
};
