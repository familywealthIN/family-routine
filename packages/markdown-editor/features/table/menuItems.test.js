import { openEditor, select } from '../../testing';
import { run } from './commands';
import { currentTable } from './grid';
import table from './index';
import { itemsFor } from './menuItems';

const TABLE = `| a | b | c |
| --- | :---: | ---: |
| d | e | f |
| g | h | i |`;

let open;
/** The items of the menu for the row or column of the cell with `text`. */
const items = (kind, text, markdown = TABLE) => {
  open = openEditor(markdown, [table]);
  select(open.editor, text, { cursor: true });
  return itemsFor(kind, currentTable(open.editor.state));
};
afterEach(() => open.destroy());

const ids = (list, key) => list.filter(item => item[key]).map(item => item.id);

describe('what can be moved', () => {
  it.each([
    ['row', 'a', ['move-before', 'move-after']],
    ['row', 'd', ['move-before']],
    ['row', 'g', ['move-after']],
    ['column', 'a', ['move-before']],
    ['column', 'b', []],
    ['column', 'c', ['move-after']],
  ])('the %s of %s cannot: %j', (kind, text, disabled) => {
    expect(ids(items(kind, text), 'disabled')).toEqual(disabled);
  });

  it('is nothing in a table of one cell', () => {
    const one = '| a |\n| --- |';
    expect(ids(items('row', 'a', one), 'disabled')).toEqual(['move-before', 'move-after']);
    open.destroy();
    expect(ids(items('column', 'a', one), 'disabled')).toEqual(['move-before', 'move-after']);
  });
});

it('marks how a column is aligned, from any of its cells', () => {
  ['d', 'e', 'i'].forEach((text, index) => {
    if (index) open.destroy();
    expect(ids(items('column', text), 'active')).toEqual([`align-${['left', 'center', 'right'][index]}`]);
  });
});

it('every item that can be used changes the table, but for the alignment it has', () => {
  ['row', 'column'].forEach((kind) => {
    const list = items(kind, 'e');
    open.destroy();
    list.filter(item => !item.disabled).forEach(({ id }) => {
      const { change, active } = items(kind, 'e').find(item => item.id === id);
      const before = open.editor.markdown.get();
      run(open.editor, tr => change(tr, currentTable(open.editor.state)));
      expect([id, open.editor.markdown.get() === before]).toEqual([id, !!active]);
      open.destroy();
    });
  });
  open = openEditor('', [table]);
});
