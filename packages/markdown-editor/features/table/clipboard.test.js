import { undo } from '@tiptap/pm/history';
import { CellSelection } from '@tiptap/pm/tables';
import { openEditor, select } from '../../testing';
import { cellPos, currentTable } from './grid';
import { readSheet, writeSheet } from './sheetText';
import { flattenTables } from './pastedTables';
import table from './index';

const TABLE = '| a | b |\n| --- | --- |\n| c | d |';

let open;
const start = (markdown = TABLE, at = null) => {
  open = openEditor(markdown, [table]);
  if (at) select(open.editor, at, { cursor: true });
  return open.editor;
};
afterEach(() => { if (open) open.destroy(); open = null; });

const markdown = () => open.editor.markdown.get();

const selectCells = (from, to) => {
  const { state, view } = open.editor;
  let found = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'table' && !found) found = { node, pos };
    return !found;
  });
  view.dispatch(state.tr.setSelection(CellSelection.create(
    state.doc, cellPos(found, ...from), cellPos(found, ...to),
  )));
};

/** What the browser does on paste: `text` and `html` as the other app wrote them. */
function paste(data, isShift = false) {
  const { view } = open.editor;
  const event = new Event('paste', { bubbles: true, cancelable: true });
  event.clipboardData = {
    getData: type => data[type] || '', files: [], items: [], types: Object.keys(data),
  };
  if (isShift) open.press('Shift', { shiftKey: true });
  view.dom.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
}
const pasteText = text => paste({ 'text/plain': text });
const pasteHtml = (html, text = 'x') => paste({ 'text/html': html, 'text/plain': text });
const copy = () => {
  const { state, view } = open.editor;
  const { dom, text } = view.serializeForClipboard(state.selection.content());
  return { html: dom.innerHTML, text };
};

const caret = () => {
  const { row, column } = currentTable(open.editor.state);
  return [row, column];
};

describe('cells as text', () => {
  it.each([
    [[['a', 'b'], ['c', '']], 'a\tb\nc\t'],
    [[['two\nlines', 'a "word"'], ['tab\there', 'x']], '"two\nlines"\t"a ""word"""\n"tab\there"\tx'],
  ])('writes and reads %j', (rows, text) => {
    expect(writeSheet(rows)).toBe(text);
    expect(readSheet(text)).toEqual(rows);
  });

  it('reads the line ends of Windows, and the one at the very end', () => {
    expect(readSheet('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('leaves a quote that does not go around a cell', () => {
    expect(readSheet('"a" b\tc')).toEqual([['"a" b', 'c']]);
  });
});

describe('copying cells', () => {
  it('gives tabs and lines, and a table', () => {
    start('| a | b | x |\n| --- | :-: | --- |\n| **c** | d<br>e | y |');
    selectCells([0, 0], [1, 1]);
    const { text, html } = copy();
    expect(text).toBe('a\tb\n**c**\t"d\ne"'.replace(/\*/g, ''));
    expect(html).toMatch(/<table.*<strong>c<\/strong>.*d<br>e/);
    expect(html).not.toContain('>x<');
  });

  it('brings the same cells back, formatting included', () => {
    start('| a | b |\n| --- | --- |\n| **c** | [d](https://x.y) |\n\nend');
    selectCells([0, 0], [1, 1]);
    const { html, text } = copy();
    select(open.editor, 'end', { cursor: true });
    open.press('Enter');
    pasteHtml(html, text);
    expect(markdown()).toBe(
      '| a | b |\n| --- | --- |\n| **c** | [d](https://x.y) |\n\nend\n\n'
      + '| a | b |\n| --- | --- |\n| **c** | [d](https://x.y) |',
    );
  });
});

describe('pasting cells into cells', () => {
  it('fills them from the cursor on', () => {
    start('| a | b |\n| --- | --- |\n| c | d |\n| e | f |', 'c');
    pasteText('1\t2\n3\t4');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    expect(caret()).toEqual([2, 1]);
  });

  it('adds the rows and columns it takes, in one step of undo', () => {
    start(TABLE, 'd');
    pasteText('1\t2\n3\t4');
    expect(markdown()).toBe('| a | b |  |\n| --- | --- | --- |\n| c | 1 | 2 |\n|  | 3 | 4 |');
    undo(open.editor.state, open.editor.view.dispatch);
    expect(markdown()).toBe(TABLE);
  });

  it('does the same with the HTML of a spreadsheet', () => {
    start(TABLE, 'a');
    pasteHtml('<meta charset="utf-8"><style>td { color: red }</style><table><colgroup><col></colgroup><tbody>'
      + '<tr><td>1</td><td><b>2</b></td></tr></tbody></table>', '1\t2');
    expect(markdown()).toBe('| 1 | **2** |\n| --- | --- |\n| c | d |');
  });

  it('starts at the first of the selected cells', () => {
    start('| a | b |\n| --- | --- |\n| c | d |\n| e | f |');
    selectCells([2, 1], [1, 0]);
    pasteText('1\t2');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |\n| e | f |');
  });

  it('adds the text of a single cell at the cursor', () => {
    start(TABLE, 'c');
    pasteHtml('<table><tr><td>1</td></tr></table>', '1');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| c1 | d |');
  });

  it('puts one value in all of the selected cells', () => {
    start('| a | b |\n| --- | --- |\n| c | d |\n| e | f |');
    selectCells([1, 0], [2, 1]);
    pasteText('x');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| x | x |\n| x | x |');
  });
});

describe('pasting text into a cell', () => {
  it('puts a word at the cursor', () => {
    start(TABLE, 'c');
    pasteText('at');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| cat | d |');
  });

  it('makes several blocks lines of the cell', () => {
    start(TABLE, 'c');
    pasteHtml('<h2>Title</h2><ul><li>one</li><li><b>two</b></li></ul><pre><code>x\ny</code></pre>');
    expect(markdown()).toBe(
      '| a | b |\n| --- | --- |\n| cTitle<br>one<br>**two**<br>`x`<br>`y` | d |',
    );
  });
});

describe('pasting paragraphs into a cell', () => {
  const HTML = '<p>one</p><p>two</p>';

  it.each([
    ['HTML', { 'text/html': HTML, 'text/plain': 'one\n\ntwo' }],
    ['text', { 'text/plain': 'one\ntwo\n' }],
  ])('keeps %s in that cell', (name, data) => {
    start('| a | b |\n| --- | --- |\n|  | d |');
    select(open.editor, 'a', { cursor: true });
    open.press('Enter');
    paste(data);
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| one<br>two | d |');
  });

  it('puts them in all of the selected cells', () => {
    start();
    selectCells([1, 0], [1, 1]);
    pasteHtml(HTML);
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| one<br>two | one<br>two |');
  });
});

describe('pasting cells into text', () => {
  it('makes a table of tab separated rows', () => {
    start('');
    pasteText('a\tb\n1\t2');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');
  });

  it.each([
    ['one line', 'a\tb'],
    ['indented code', '\tif (a)\n\tb()'],
    ['rows of different widths', 'a\tb\nc'],
  ])('does not with %s', (name, text) => {
    start('');
    pasteText(text);
    expect(open.editor.state.doc.firstChild.type.name).not.toBe('table');
    expect(open.editor.state.doc.textContent).toContain('a');
  });

  it('does not with Shift, which pastes the text as it is', () => {
    start('');
    paste({ 'text/plain': 'a\tb\n1\t2' }, true);
    expect(open.editor.state.doc.childCount).toBe(2);
    expect(open.editor.state.doc.firstChild.type.name).toBe('paragraph');
  });

  it('gives the text of a single cell', () => {
    start('x', 'x');
    pasteHtml('<table><tr><td>1</td></tr></table>');
    expect(markdown()).toBe('x1');
  });

  it('takes merged cells apart and keeps one paragraph in each', () => {
    start('');
    pasteHtml('<table><tr><th colspan="2">Wide</th><th>x</th></tr>'
      + '<tr><td rowspan="2"><p>one</p><p>two</p></td><td>c</td><td>d</td></tr>'
      + '<tr><td>e</td><td><ul><li>f</li><li>g</li></ul></td></tr></table>');
    expect(markdown()).toBe('| Wide |  | x |\n| --- | --- | --- |\n'
      + '| one<br>two | c | d |\n|  | e | f<br>g |');
  });

  it('keeps the alignment that markdown has', () => {
    start('');
    pasteHtml('<table><tr><th style="text-align: right">a</th><th style="text-align: justify">b</th></tr>'
      + '<tr><td>1</td><td>2</td></tr></table>');
    expect(markdown()).toBe('| a | b |\n| ---: | --- |\n| 1 | 2 |');
  });
});

describe('tables of other apps', () => {
  const cell = html => flattenTables(`<table><tbody><tr><td>${html}</td></tr></tbody></table>`)
    .replace(/^.*<td>|<\/td>.*$/g, '');

  it.each([
    ['<p>a</p><p>b</p>', 'a<br>b'],
    ['a<div>b</div>c', 'a<br>b<br>c'],
    ['<div><div>a</div></div>', 'a'],
    ['a<br><p>b</p>', 'a<br>b'],
    ['<p><b>a</b></p>\n<p></p>\n<p>b</p>', '<b>a</b>\n\n<br>b'],
    ['<p>a</p><table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>', 'a<br>1 2<br>3 4'],
  ])('%s', (html, flat) => {
    expect(cell(html).replace(/\s*\n\s*/g, '')).toBe(flat.replace(/\s*\n\s*/g, ''));
  });

  it('leaves a page without tables as it is', () => {
    expect(flattenTables('<p>a<p>b')).toBe('<p>a<p>b');
  });

  it('puts a caption above the table', () => {
    expect(flattenTables('<table><caption>Name</caption><tbody><tr><td>a</td></tr></tbody></table>'))
      .toBe('<p>Name</p><table><tbody><tr><td>a</td></tr></tbody></table>');
  });
});

describe('cutting', () => {
  const cut = () => {
    const { state, view } = open.editor;
    view.dispatch(state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
  };

  it('empties some cells', () => {
    start();
    selectCells([1, 0], [1, 1]);
    cut();
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n|  |  |');
  });

  it('takes the table when all of it is selected, and undo brings it back', () => {
    start(`one\n\n${TABLE}`);
    selectCells([0, 0], [1, 1]);
    cut();
    expect(markdown()).toBe('one');
    undo(open.editor.state, open.editor.view.dispatch);
    expect(markdown()).toBe(`one\n\n${TABLE}`);
  });
});
