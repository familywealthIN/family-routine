import { undo } from '@tiptap/pm/history';
import { openEditor, select } from '../../testing';
import { currentTable } from './grid';
import table from './index';

let open;
const typed = (text, value = '') => {
  open = openEditor(value, [table]);
  open.type(text);
  open.press('Enter');
  return open;
};
afterEach(() => open.destroy());

const markdown = () => open.editor.markdown.get();
const caret = () => {
  const { row, column } = currentTable(open.editor.state);
  return [row, column];
};

describe('a header typed as markdown', () => {
  it('makes a table, with the cursor in the row below', () => {
    typed('| a | b |');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n|  |  |');
    expect(caret()).toEqual([1, 0]);
  });

  it('is text again after undo', () => {
    typed('|a|b|');
    undo(open.editor.state, open.editor.view.dispatch);
    expect(open.editor.state.doc.textContent).toBe('|a|b|');
    expect(open.editor.state.doc.childCount).toBe(1);
  });

  it('keeps formatting, and pipes that are text', () => {
    open = openEditor('\\|a\\|**b**\\|`c|d`\\|e\\\\\\|f\\|', [table]);
    select(open.editor, '|f|', { cursor: true });
    open.press('Enter');
    expect(markdown()).toBe('| a | **b** | `c\\|d` | e\\|f |\n| --- | --- | --- | --- |\n|  |  |  |  |');
  });

  it.each([
    '|a|', 'a|b', '||', '||||', '|a|b', '|a|b\\|',
  ])('leaves %s as text', (text) => {
    typed(text);
    expect(open.editor.state.doc.textContent).toBe(text);
    expect(open.editor.state.doc.childCount).toBe(2);
  });

  it('is not read in code', () => {
    open = openEditor('```\nx\n```', [table]);
    select(open.editor, 'x', { cursor: true });
    open.press('Enter');
    open.type('|a|b|');
    open.press('Enter');
    expect(open.editor.state.doc.textContent).toContain('x\n|a|b|\n');
  });
});

describe('going on with the source', () => {
  it('takes the alignments from a row of dashes', () => {
    typed('|a|b|c|');
    open.type('|:-:|--:|---|');
    open.press('Enter');
    expect(markdown()).toBe('| a | b | c |\n| :---: | ---: | --- |\n|  |  |  |');
    expect(caret()).toEqual([1, 0]);
  });

  it('fills a row, and goes on to the next', () => {
    typed('|a|b|');
    open.type('|c|d|');
    open.press('Enter');
    open.type('|e||');
    open.press('Enter');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| c | d |\n| e |  |\n|  |  |');
    expect(caret()).toEqual([3, 0]);
  });

  it('is text where the numbers of cells differ', () => {
    typed('|a|b|');
    open.type('|c|');
    open.press('Enter');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| \\|c\\| |  |\n|  |  |');
  });
});
