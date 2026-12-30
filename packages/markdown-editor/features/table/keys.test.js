import { undo } from '@tiptap/pm/history';
import { GapCursor } from '@tiptap/pm/gapcursor';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { openEditor, select } from '../../testing';
import { cellPos, currentTable } from './grid';
import everyFeature from './fixtures/everyFeature';
import table from './index';

const MOD = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };
const TABLE = '| a | b |\n| --- | --- |\n| c | d |';
const EMPTY = '|  |  |\n| --- | --- |\n|  |  |';

let open;
const start = (markdown = TABLE, at = null, features = [table]) => {
  open = openEditor(markdown, features);
  if (at) select(open.editor, at, { cursor: true });
  return open;
};
afterEach(() => open.destroy());

const markdown = () => open.editor.markdown.get();

/** Row, column and the text with the cursor in it. */
const caret = () => {
  const { state } = open.editor;
  const { row, column } = currentTable(state);
  const { $from } = state.selection;
  const { textContent } = $from.parent;
  return [row, column, `${textContent.slice(0, $from.parentOffset)}|${textContent.slice($from.parentOffset)}`];
};

/** What a browser does with a key in a gap, where no text is to put it in. */
const typeInGap = ({ state, view }, text) => {
  expect(state.selection).toBeInstanceOf(GapCursor);
  view.dispatch(state.tr.insertText(text));
};

/** Puts the cursor in a cell, or selects from there to another. */
function goTo([row, column], to) {
  const { state, view } = open.editor;
  let found = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'table' && !found) found = { node, pos };
    return !found;
  });
  if (to) {
    view.dispatch(state.tr.setSelection(CellSelection.create(
      state.doc, cellPos(found, row, column), cellPos(found, ...to),
    )));
  } else {
    open.editor.commands.setTextSelection(cellPos(found, row, column) + 2);
  }
}

describe('Tab', () => {
  it('goes from cell to cell and back', () => {
    const { press } = start(TABLE, 'a');
    press('Tab');
    expect(caret()).toEqual([0, 1, 'b|']);
    press('Tab');
    expect(caret()).toEqual([1, 0, 'c|']);
    press('Tab', { shiftKey: true });
    press('Tab', { shiftKey: true });
    expect(caret()).toEqual([0, 0, 'a|']);
    // It never leaves the text for the next field on the page.
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(caret()).toEqual([0, 0, 'a|']);
    expect(markdown()).toBe(TABLE);
  });

  it('adds a row after the last cell', () => {
    const { press, type, editor } = start(TABLE, 'd');
    press('Tab');
    expect(caret()).toEqual([2, 0, '|']);
    type('e');
    expect(markdown()).toBe(`${TABLE}\n| e |  |`);
    undo(editor.state, editor.view.dispatch);
    expect(markdown()).toBe(TABLE);
  });
});

describe('Mod-Enter', () => {
  it('goes on below the table, from any cell or several', () => {
    const { press, editor } = start(`${TABLE}\n\nend`, 'a');
    press('Enter', MOD);
    editor.commands.insertContent('next');
    expect(markdown()).toBe(`${TABLE}\n\nnext\n\nend`);
    goTo([1, 0], [1, 1]);
    press('Enter', MOD);
    editor.commands.insertContent('more');
    expect(markdown()).toBe(`${TABLE}\n\nmore\n\nnext\n\nend`);
  });

  it('takes the empty line that is there, and is one step to undo', () => {
    const { press, editor } = start(TABLE, 'a');
    const before = editor.getJSON();
    press('Enter', MOD);
    const { doc } = editor.state;
    press('ArrowUp');
    goTo([0, 0]);
    press('Enter', MOD);
    expect(editor.state.doc.eq(doc)).toBe(true);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });
});

describe('Enter', () => {
  it('goes to the cell below, whatever is selected in the text', () => {
    const { press, editor } = start(TABLE);
    select(editor, 'b');
    press('Enter');
    expect(caret()).toEqual([1, 1, 'd|']);
    expect(markdown()).toBe(TABLE);
  });

  it('adds a row below the last, and leaves the table from an empty one', () => {
    const { press, type } = start(TABLE, 'd');
    press('Enter');
    expect(markdown()).toBe(`${TABLE}\n|  |  |`);
    expect(caret()).toEqual([2, 1, '|']);
    press('Enter');
    expect(markdown()).toBe(TABLE);
    type('Below');
    expect(markdown()).toBe(`${TABLE}\n\nBelow`);
  });

  it('leaves a table with nothing in it as it is', () => {
    const { press, type } = start(EMPTY);
    goTo([1, 0]);
    press('Enter');
    type('Below');
    expect(markdown()).toBe(`${EMPTY}\n\nBelow`);
  });

  it('makes room between the table and the text below', () => {
    const { press, type } = start(`${TABLE}\n\nEnd`, 'd');
    press('Enter');
    press('Enter');
    type('Between');
    expect(markdown()).toBe(`${TABLE}\n\nBetween\n\nEnd`);
  });

  it('breaks the line with Shift', () => {
    const { press, type } = start(TABLE, 'c');
    press('Enter', { shiftKey: true });
    type('more');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| c<br>more | d |');
  });
});

describe('Backspace', () => {
  it('does nothing at the start of a cell', () => {
    const { press, editor } = start(`Over\n\n${TABLE}\n\nUnder`);
    [[0, 0], [0, 1], [1, 0], [1, 1]].forEach((cell) => {
      goTo(cell);
      [{}, MOD, { altKey: true }].forEach((keys) => {
        expect(press('Backspace', keys).defaultPrevented).toBe(true);
      });
    });
    select(editor, 'd', { cursor: true });
    expect(press('Delete').defaultPrevented).toBe(true);
    expect(markdown()).toBe(`Over\n\n${TABLE}\n\nUnder`);
  });

  it('removes an empty row, and goes to the one above', () => {
    const { press, editor } = start(`${TABLE}\n|  |  |`);
    goTo([2, 1]);
    press('Backspace');
    expect(markdown()).toBe(TABLE);
    expect(caret()).toEqual([1, 1, 'd|']);
    undo(editor.state, editor.view.dispatch);
    expect(markdown()).toBe(`${TABLE}\n|  |  |`);
  });

  it('keeps an empty header above rows with text', () => {
    const { press } = start('|  |  |\n| --- | --- |\n| c | d |');
    goTo([0, 0]);
    press('Backspace');
    expect(markdown()).toBe('|  |  |\n| --- | --- |\n| c | d |');
  });

  it('removes a table with nothing in it', () => {
    const { press, type } = start(`Above\n\n${EMPTY}`);
    goTo([1, 1]);
    press('Backspace');
    expect(caret()).toEqual([0, 1, '|']);
    press('Backspace');
    type('x');
    expect(markdown()).toBe('Above\n\nx');
  });

  it.each(['Backspace', 'Delete'])('%s empties selected cells, then removes their row', (key) => {
    const { press, editor } = start(`${TABLE}\n| e | f |`);
    goTo([1, 0], [1, 1]);
    press(key);
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n|  |  |\n| e | f |');
    expect(caret()).toEqual([1, 0, '|']);
    goTo([1, 0], [1, 1]);
    press(key);
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| e | f |');
    undo(editor.state, editor.view.dispatch);
    undo(editor.state, editor.view.dispatch);
    expect(markdown()).toBe(`${TABLE}\n| e | f |`);
  });

  it('removes selected columns that are empty', () => {
    const { press } = start('| a |  |\n| :-- | --: |\n| c |  |');
    goTo([0, 1], [1, 1]);
    press('Backspace');
    expect(markdown()).toBe('| a |\n| :--- |\n| c |');
  });

  it('empties part of a row without removing it', () => {
    const { press } = start(TABLE);
    goTo([1, 1], [1, 1]);
    press('Backspace');
    press('Backspace');
    expect(markdown()).toBe('| a | b |\n| --- | --- |\n| c |  |');
  });

  it('takes the table with it when all of it is selected', () => {
    const { press, type, editor } = start(`Above\n\n${TABLE}`, 'a');
    press('a', MOD);
    press('a', MOD);
    press('Backspace');
    type('x');
    expect(markdown()).toBe('Above\n\nx');
    undo(editor.state, editor.view.dispatch);
    expect(markdown()).toBe(`Above\n\n${TABLE}`);
  });

  it('selects the table from the line below, and then removes it', () => {
    const { press } = start(`${TABLE}\n\nBelow`);
    open.editor.commands.setTextSelection(select(open.editor, 'Below').from);
    press('Backspace');
    expect(markdown()).toBe(`${TABLE}\n\nBelow`);
    expect(open.editor.state.selection).toBeInstanceOf(CellSelection);
    press('Backspace');
    open.type('x');
    expect(markdown()).toBe('x\n\nBelow');
  });
});

describe('selected cells', () => {
  it('are left by Escape, an arrow or Enter', () => {
    const { press } = start(TABLE);
    ['Escape', 'ArrowLeft', 'Enter'].forEach((key) => {
      goTo([0, 0], [1, 0]);
      expect(press(key).defaultPrevented).toBe(true);
      expect(caret()).toEqual([1, 0, 'c|']);
    });
    expect(markdown()).toBe(TABLE);
  });

  it('are replaced by what is typed', () => {
    const { type, editor } = start(TABLE);
    goTo([0, 0], [1, 0]);
    type('xy');
    expect(markdown()).toBe('| xy | b |\n| --- | --- |\n|  | d |');
    undo(editor.state, editor.view.dispatch);
    expect(markdown()).toBe(TABLE);
  });

  it.each([
    ['alone', [table]],
    ['with every feature', everyFeature],
  ])('grow with each Mod-a, %s', (name, features) => {
    const { press, editor } = start(`Above\n\n${TABLE}`, 'c', features);
    press('a', MOD);
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('c');
    press('a', MOD);
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    expect(editor.state.selection.ranges).toHaveLength(4);
    press('a', MOD);
    expect(editor.state.selection).toBeInstanceOf(AllSelection);
  });
});

describe('a selection from the text around a table', () => {
  /** Selects from `from` to `to`, which may be before it. */
  const selectFrom = (from, to) => {
    const { state, view } = open.editor;
    const find = text => {
      let found = 0;
      state.doc.descendants((node, pos) => { if (node.text === text) found = pos + text.length; });
      return found;
    };
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, find(from), find(to))));
  };
  const selected = () => {
    const { doc, selection } = open.editor.state;
    return doc.textBetween(selection.from, selection.to, '/');
  };

  it.each([
    ['ArrowDown', 'One', 'a', '/a/b/c/d/'],
    ['ArrowRight', 'One', 'c', '/a/b/c/d/'],
    ['ArrowUp', 'Two', 'd', '/a/b/c/d/Two'],
    ['ArrowLeft', 'Two', 'b', '/a/b/c/d/Two'],
  ])('takes all of it with Shift and %s', (key, from, to, expected) => {
    const { press } = start(`One\n\n${TABLE}\n\nTwo`);
    selectFrom(from, to);
    press(key, { shiftKey: true });
    expect(selected()).toBe(expected);
    press('Backspace');
    expect(markdown()).toBe(from === 'One' ? 'OneTwo' : 'One');
    undo(open.editor.state, open.editor.view.dispatch);
    expect(markdown()).toBe(`One\n\n${TABLE}\n\nTwo`);
  });

  it('ends at the edge of a table with nothing beyond', () => {
    const { press } = start(`${TABLE}\n\nTwo`);
    selectFrom('Two', 'c');
    for (let i = 0; i < 2; i += 1) {
      press('ArrowUp', { shiftKey: true });
      expect(selected()).toBe('a/b/c/d/Two');
    }
  });

  it.each([
    ['in the page', [table], text => text],
    ['in the page, with every feature', everyFeature, text => text],
    ['in a quote', everyFeature, text => `> ${text.replace(/\n/g, '\n> ').replace(/> \n/g, '>\n')}`],
  ])('takes a table at the top along, %s', (name, features, wrap) => {
    const value = wrap(`${TABLE}\n\nTwo\n\nThree`);
    const { press, type, editor } = start(value, null, features);
    const again = () => {
      undo(editor.state, editor.view.dispatch);
      expect(markdown()).toBe(value);
      selectFrom('Two', 'c');
      press('ArrowUp', { shiftKey: true });
    };
    selectFrom('Two', 'c');
    press('ArrowUp', { shiftKey: true });
    type('x');
    expect(markdown()).toBe(wrap('x\n\nThree'));
    again();
    press('Backspace');
    expect(markdown().replace(/^[>\s]*/, '')).toBe('Three');
    again();
    editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent', 'cut'));
    expect(markdown().replace(/^[>\s]*/, '')).toBe('Three');
    editor.state.doc.check();
  });

  it('stays a table of one cell when that is only marked', () => {
    const { editor } = start('| a |\n| --- |\n\nTwo');
    const { doc } = editor.state;
    const { from } = select(editor, 'a');
    editor.commands.setTextSelection({ from, to: doc.content.size - 1 });
    editor.commands.toggleBold();
    expect(markdown()).toBe('| **a** |\n| --- |\n\n**Two**');
  });

  it('leaves the text alone when only part of the table is in it', () => {
    const { press } = start(`One\n\n${TABLE}\n\nTwo`);
    selectFrom('One', 'a');
    press('Backspace');
    expect(markdown()).toBe(`One\n\n${TABLE.replace('a', '')}\n\nTwo`);
  });
});

describe('arrows', () => {
  it('go from cell to cell', () => {
    const { press } = start(TABLE, 'a');
    press('ArrowRight');
    expect(caret()).toEqual([0, 1, '|b']);
    press('ArrowLeft');
    expect(caret()).toEqual([0, 0, 'a|']);
  });

  it('reach a place to write before and after a table that is all there is', () => {
    const { press, type, editor } = start(TABLE);
    goTo([0, 0]);
    press('ArrowLeft');
    typeInGap(editor, 'Above');
    type('!');
    expect(markdown()).toBe(`Above!\n\n${TABLE}`);
    select(editor, 'd', { cursor: true });
    press('ArrowRight');
    type('Below');
    expect(markdown()).toBe(`Above!\n\n${TABLE}\n\nBelow`);
  });

  it('go to the text around the table', () => {
    const { press, type, editor } = start(`Above\n\n${TABLE}\n\nBelow`);
    goTo([0, 0]);
    press('ArrowLeft');
    type('!');
    select(editor, 'd', { cursor: true });
    press('ArrowRight');
    type('!');
    expect(markdown()).toBe(`Above!\n\n${TABLE}\n\n!Below`);
  });

  it.each([
    ['two tables', `${TABLE}\n\n${EMPTY}`, `${TABLE}\n\nx\n\n${EMPTY}`],
    ['the end of a quote', `> ${TABLE.replace(/\n/g, '\n> ')}\n\nBelow`,
      `> ${TABLE.replace(/\n/g, '\n> ')}\n>\n> x\n\nBelow`],
  ])('find room between or after %s', (name, before, after) => {
    const { press, editor } = start(before, 'd');
    press('ArrowRight');
    typeInGap(editor, 'x');
    expect(markdown()).toBe(after);
  });
});

/** What is typed at the start of a line for a block has no place in a cell. */
describe('typing in a cell, with every feature', () => {
  const features = everyFeature;

  it.each([
    '# x', '- x', '* x', '1. x', '[] x', '[ ] x', '> x', '>> x', '--- x', '``` x', '!!! x', '| x',
  ])('leaves %s as text', (text) => {
    const { type, editor } = start(EMPTY, null, features);
    goTo([1, 0]);
    type(text);
    const { node } = currentTable(editor.state);
    expect(node.toString()).toMatch(/^table\(tableRow/);
    expect(node.childCount).toBe(2);
    expect(node.child(1).firstChild.textContent.replace('—', '---')).toBe(text);
    editor.state.doc.check();
    expect(editor.state.doc.childCount).toBeLessThan(3);
  });

  it('still formats', () => {
    const { type, press } = start(EMPTY, null, features);
    goTo([1, 0]);
    type('**b** `c`');
    press('Tab');
    type('d');
    expect(markdown()).toBe('|  |  |\n| --- | --- |\n| **b** `c` | d |');
  });
});
