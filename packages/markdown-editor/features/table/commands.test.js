import { undo } from '@tiptap/pm/history';
import { insertBlock } from '../../core/blocks';
import { openEditor, select } from '../../testing';
import {
  columns, fillCells, rows, run,
} from './commands';
import { currentTable } from './grid';
import table from './index';

const TABLE = `| a | b | c |
| --- | :---: | ---: |
| d | e | f |
| g | h | i |`;

let open;
const start = (markdown = TABLE, at = 'e') => {
  open = openEditor(markdown, [table]);
  if (at) select(open.editor, at, { cursor: true });
  return open.editor;
};
afterEach(() => open.destroy());

/** The table without its spaces, as `abc/def/ghi`. */
const cells = editor => editor.markdown.get().split('\n')
  .filter((line, index) => index !== 1)
  .map(line => line.slice(2, -2).split(' | ').map(cell => cell.trim() || '.').join(''))
  .join('/');

const rule = editor => editor.markdown.get().split('\n')[1];

/** The cell with the cursor, and the text on either side of it. */
const caret = ({ state }) => {
  const { row, column } = currentTable(state);
  const { $from } = state.selection;
  const { textContent } = $from.parent;
  return [row, column, `${textContent.slice(0, $from.parentOffset)}|${textContent.slice($from.parentOffset)}`];
};

const change = (editor, act) => run(editor, tr => act(tr, currentTable(editor.state)));

describe('rows and columns', () => {
  it.each([
    ['a row above', 'e', rows, 'insert', [1], 'abc/.../def/ghi', [1, 1, '|']],
    ['a row below', 'i', rows, 'insert', [3], 'abc/def/ghi/...', [3, 2, '|']],
    ['a row above the header', 'b', rows, 'insert', [0], '.../abc/def/ghi', [0, 1, '|']],
    ['a row moved down', 'e', rows, 'move', [1], 'abc/ghi/def', [2, 1, 'e|']],
    ['a row moved up', 'h', rows, 'move', [-1], 'abc/ghi/def', [1, 1, 'h|']],
    ['a row twice', 'e', rows, 'duplicate', [], 'abc/def/def/ghi', [2, 1, 'e|']],
    ['the header twice', 'a', rows, 'duplicate', [], 'abc/abc/def/ghi', [1, 0, 'a|']],
    ['a row cleared', 'e', rows, 'clear', [], 'abc/.../ghi', [1, 1, '|']],
    ['a row less', 'e', rows, 'remove', [], 'abc/ghi', [1, 1, 'h|']],
    ['the last row less', 'h', rows, 'remove', [], 'abc/def', [1, 1, 'e|']],
    ['two rows less', 'e', rows, 'remove', [1, 2], 'abc', [0, 1, 'b|']],
    ['a column left', 'e', columns, 'insert', [1], 'a.bc/d.ef/g.hi', [1, 1, '|']],
    ['a column right', 'f', columns, 'insert', [3], 'abc./def./ghi.', [1, 3, '|']],
    ['a column moved right', 'e', columns, 'move', [1], 'acb/dfe/gih', [1, 2, 'e|']],
    ['a column moved left', 'e', columns, 'move', [-1], 'bac/edf/hgi', [1, 0, 'e|']],
    ['a column twice', 'e', columns, 'duplicate', [], 'abbc/deef/ghhi', [1, 2, 'e|']],
    ['a column cleared', 'e', columns, 'clear', [], 'a.c/d.f/g.i', [1, 1, '|']],
    ['a column less', 'e', columns, 'remove', [], 'ac/df/gi', [1, 1, 'f|']],
    ['the last column less', 'f', columns, 'remove', [], 'ab/de/gh', [1, 1, 'e|']],
    ['two columns less', 'e', columns, 'remove', [0, 2], 'c/f/i', [1, 0, 'f|']],
  ])('%s, and back', (name, at, side, act, args, expected, cursor) => {
    const editor = start(TABLE, at);
    change(editor, (tr, now) => side[act](tr, now, ...args));
    expect(cells(editor)).toBe(expected);
    expect(caret(editor)).toEqual(cursor);
    editor.state.doc.check();
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe(TABLE);
  });

  it('takes alignment along with its column', () => {
    const editor = start();
    change(editor, (tr, now) => columns.move(tr, now, -1));
    expect(rule(editor)).toBe('| :---: | --- | ---: |');
    change(editor, (tr, now) => columns.insert(tr, now, 1));
    expect(rule(editor)).toBe('| :---: | --- | --- | ---: |');
  });

  it('aligns every cell of a column, new rows included', () => {
    const editor = start(TABLE, 'd');
    change(editor, (tr, now) => columns.align(tr, now, 'right'));
    expect(rule(editor)).toBe('| ---: | :---: | ---: |');
    change(editor, (tr, now) => rows.insert(tr, now, 3));
    const { row, node } = currentTable(editor.state);
    expect(node.child(row).children.map(cell => cell.attrs.align)).toEqual(['right', 'center', 'right']);
    change(editor, (tr, now) => columns.align(tr, now, null));
    expect(rule(editor)).toBe('| --- | :---: | ---: |');
  });

  it('makes the next row the header when the header goes', () => {
    const editor = start(TABLE, 'b');
    change(editor, (tr, now) => rows.remove(tr, now));
    expect(cells(editor)).toBe('def/ghi');
    expect(rule(editor)).toBe('| --- | :---: | ---: |');
    const { node } = currentTable(editor.state);
    expect(node.children.map(row => row.firstChild.type.name)).toEqual(['tableHeader', 'tableCell']);
  });

  it.each([['row', rows], ['column', columns]])('takes the table away with its last %s', (name, side) => {
    const editor = start('Text\n\n| a |\n| --- |', 'a');
    change(editor, (tr, now) => side.remove(tr, now));
    expect(editor.markdown.get()).toBe('Text');
    editor.commands.insertContent('here');
    expect(editor.markdown.get()).toBe('Text\n\nhere');
  });

  it('is a step of undo of its own, also right after typing', () => {
    const editor = start();
    open.type('!');
    change(editor, (tr, now) => rows.insert(tr, now, 2));
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe(TABLE.replace('e', 'e!'));
  });

  it('writes into cells, and grows for what does not fit', () => {
    const editor = start(TABLE, 'i');
    const text = value => editor.schema.text(value);
    change(editor, (tr, now) => fillCells(tr, now, [[text('1'), text('2')], [text('3')]]));
    expect(cells(editor)).toBe('abc./def./gh12/..3.');
    expect(caret(editor)).toEqual([3, 3, '|']);
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe(TABLE);
  });
});

describe('the table block', () => {
  const block = table.blocks[0];
  const EMPTY = '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |';

  it('is a table of three by three with the cursor in the first cell', () => {
    const editor = start('', null);
    insertBlock(editor, block);
    expect(editor.markdown.get()).toBe(EMPTY);
    expect(caret(editor)).toEqual([0, 0, '|']);
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe('');
  });

  it('goes below a line that has text', () => {
    const editor = start('Text\n\nMore', 'Text');
    insertBlock(editor, block);
    open.type('x');
    expect(editor.markdown.get()).toBe(`Text\n\n${EMPTY.replace('|  |', '| x |')}\n\nMore`);
  });
});
