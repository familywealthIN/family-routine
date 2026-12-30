import { Node } from '@tiptap/core';
import {
  BulletList, ListItem, OrderedList, TaskItem, TaskList,
} from '@tiptap/extension-list';
import {
  Table, TableCell, TableHeader, TableRow,
} from '@tiptap/extension-table';
import { history, undo } from '@tiptap/pm/history';
import { Slice, Fragment } from '@tiptap/pm/model';
import {
  AllSelection, EditorState, Selection, TextSelection,
} from '@tiptap/pm/state';
import { openEditor } from '../../testing';
import { BlockSelection } from './BlockSelection';
import {
  addLine, deleteBlocks, duplicateBlocks, editText, extendSelection, moveBlocksTo, moveDown, moveUp,
  selectAll, selectBlock, selectBlocks, selectNext,
} from './commands';

/**
 * Lists, a callout and a toggle in the shape of the real ones. The commands
 * know blocks by their shape, so that is what they are tested on.
 */
const block = (name, options) => Node.create({
  name, group: 'block', renderHTML: () => ['div', 0], ...options,
});
const shapes = {
  name: 'shapes',
  extensions: () => [
    BulletList, OrderedList, TaskList,
    ListItem.extend({ content: 'paragraph block*' }),
    TaskItem.extend({ content: 'paragraph block*' }),
    block('callout', { content: 'block+' }),
    block('toggle', { content: 'summary body' }),
    block('summary', { content: 'inline*', group: '' }),
    block('body', { content: 'block+', group: '' }),
    Table, TableRow, TableHeader, TableCell,
  ],
};

const { editor, destroy } = openEditor('', [shapes]);
const { schema } = editor;
afterAll(destroy);

const make = (type, attrs) => (...content) => schema.nodes[type].create(
  attrs, content.map(child => (typeof child === 'string' ? schema.text(child) : child)),
);
const doc = make('doc');
const p = make('paragraph');
const h1 = make('heading', { level: 1 });
const hr = make('horizontalRule');
const quote = make('blockquote');
const callout = make('callout');
const ul = make('bulletList');
const todos = make('taskList');
const li = (text, ...blocks) => make('listItem')(text ? p(text) : p(), ...blocks);
const todo = (text, ...blocks) => make('taskItem', { checked: true })(p(text), ...blocks);
const toggle = (title, ...blocks) => make('toggle')(make('summary')(title), make('body')(...blocks));
const table = (...cells) => make('table')(make('tableRow')(
  ...cells.map(text => make('tableCell')(p(text))),
));

/** Where `text` starts in `document`. */
function find(document, text) {
  let found = null;
  document.descendants((node, pos) => {
    if (found === null && node.isText && node.text.includes(text)) found = pos + node.text.indexOf(text);
  });
  if (found === null) throw new Error(`"${text}" is not in the document`);
  return found;
}

/** A state with the cursor before `text`, or with `text` to `to` selected. */
function cursor(document, text, to = null) {
  const from = find(document, text);
  return EditorState.create({
    doc: document,
    selection: TextSelection.create(document, from, to ? find(document, to) + to.length : from),
    plugins: [history()],
  });
}

/** The state after `command`, or null when it does not apply. */
function run(state, command) {
  let next = null;
  const applied = command(state, (tr) => { next = state.apply(tr); });
  expect(applied).toBe(!!next);
  // Asking without `dispatch`, as menus do to grey a row out, agrees.
  expect(command(state)).toBe(applied);
  if (next) next.doc.check();
  return next;
}

/** The same with whole blocks selected, from the one with `text` to `to`'s. */
const blocks = (document, text, to = text) => run(
  cursor(document, text), selectBlock(find(document, text), find(document, to)),
);

const selected = ({ selection }) => (selection instanceof BlockSelection
  ? selection.blocks.map(({ node }) => node.textContent) : null);
const expectDoc = (state, expected) => expect(String(state.doc)).toBe(String(expected));

/** The text before the cursor in its block, and after it. */
function caret({ selection }) {
  expect(selection).toBeInstanceOf(TextSelection);
  expect(selection.empty).toBe(true);
  const { parent, parentOffset } = selection.$head;
  return `${parent.textBetween(0, parentOffset)}|${parent.textBetween(parentOffset, parent.content.size)}`;
}

describe('what counts as a block', () => {
  const around = (document, text) => {
    const [found] = blocks(document, text).selection.blocks;
    return found.node.type.name;
  };

  it('is the item, not its paragraph or its list', () => {
    expect(around(doc(ul(li('a'), li('b'))), 'b')).toBe('listItem');
    expect(around(doc(ul(li('a', ul(li('deep'))))), 'deep')).toBe('listItem');
    expect(around(doc(todos(todo('a'))), 'a')).toBe('taskItem');
  });

  it('is the quote or callout on its first line, and what is inside it after that', () => {
    const document = doc(quote(p('first'), h1('second')), callout(p('note'), ul(li('item'))));
    expect(around(document, 'first')).toBe('blockquote');
    expect(around(document, 'second')).toBe('heading');
    expect(around(document, 'note')).toBe('callout');
    expect(around(document, 'item')).toBe('listItem');
  });

  it('is the toggle on its title, and each block in its body', () => {
    const document = doc(toggle('title', p('one'), p('two')));
    expect(around(document, 'title')).toBe('toggle');
    expect(around(document, 'one')).toBe('paragraph');
  });

  it('is the whole table, from any cell', () => {
    expect(around(doc(table('x', 'y')), 'y')).toBe('table');
  });

  it('has no half blocks: across depths, the blocks around both are selected', () => {
    const document = doc(p('top'), ul(li('a', ul(li('deep'))), li('b')), p('end'));
    expect(selected(blocks(document, 'deep', 'b'))).toEqual(['adeep', 'b']);
    expect(selected(blocks(document, 'deep', 'end'))).toEqual(['adeep', 'b', 'end']);
    expect(selected(blocks(document, 'end', 'top'))).toEqual(['top', 'adeep', 'b', 'end']);
  });
});

describe('selecting', () => {
  const nested = doc(p('one'), ul(li('a', p('under a')), li('b')), p('two'));

  it('selects the block around the cursor and goes back to the same place', () => {
    const state = run(cursor(nested, 'der a'), selectBlocks);
    expect(selected(state)).toEqual(['under a']);
    expect(caret(run(state, editText))).toBe('un|der a');
  });

  it('selects every block a text selection touches', () => {
    expect(selected(run(cursor(nested, 'ne', 'tw'), selectBlocks)))
      .toEqual(['one', 'aunder a', 'b', 'two']);
  });

  it('steps through the blocks as they are seen, nested ones too', () => {
    let state = blocks(nested, 'one');
    const seen = [];
    while (state) {
      seen.push(selected(state));
      state = run(state, selectNext(1));
    }
    expect(seen).toEqual([['one'], ['aunder a'], ['under a'], ['b'], ['two']]);

    state = blocks(nested, 'two');
    const back = [];
    while (state) {
      back.push(selected(state));
      state = run(state, selectNext(-1));
    }
    expect(back).toEqual(seen.reverse());
  });

  it('skips what does not show', () => {
    const document = doc(toggle('title', p('hidden')), p('after'));
    const isSeen = pos => document.nodeAt(pos).textContent !== 'hidden';
    expect(selected(run(blocks(document, 'title'), selectNext(1, isSeen)))).toEqual(['after']);
    expect(selected(run(blocks(document, 'after'), selectNext(-1, isSeen)))).toEqual(['titlehidden']);
  });

  it('an arrow leaves several blocks for the one beside them', () => {
    const document = doc(p('a'), p('b'), p('c'), p('d'));
    expect(selected(run(blocks(document, 'b', 'c'), selectNext(1)))).toEqual(['d']);
    expect(selected(run(blocks(document, 'b', 'c'), selectNext(-1)))).toEqual(['a']);
    expect(selected(run(blocks(document, 'a', 'b'), selectNext(-1)))).toEqual(['a']);
  });

  it('extends by a block, out of a list at its edge, and back again', () => {
    let state = blocks(nested, 'under a');
    const steps = [1, 1, -1, -1].map((direction) => {
      state = run(state, extendSelection(direction));
      return selected(state);
    });
    expect(steps).toEqual([['aunder a', 'b'], ['aunder a', 'b', 'two'], ['aunder a', 'b'], ['under a']]);
  });

  it('extends up and shrinks back from the far end', () => {
    const document = doc(p('a'), p('b'), p('c'));
    let state = run(blocks(document, 'c'), extendSelection(-1));
    state = run(state, extendSelection(-1));
    expect(selected(state)).toEqual(['a', 'b', 'c']);
    expect(run(state, extendSelection(-1))).toBe(null);
    expect(selected(run(state, extendSelection(1)))).toEqual(['b', 'c']);
  });

  it('selects all: first the text of the block, then everything', () => {
    let state = run(cursor(nested, 'der a'), selectAll);
    expect(state.doc.textBetween(state.selection.from, state.selection.to)).toBe('under a');
    state = run(state, selectAll);
    expect(state.selection).toBeInstanceOf(AllSelection);
    const empty = doc(p(), p('b'));
    state = EditorState.create({ doc: empty, selection: TextSelection.create(empty, 1) });
    expect(run(state, selectAll).selection).toBeInstanceOf(AllSelection);
    expect(selected(run(blocks(nested, 'b'), selectAll))).toEqual(['one', 'aunder a', 'b', 'two']);
  });

  it('survives edits around it, and undo', () => {
    let state = blocks(doc(p('a'), p('b'), p('c')), 'b', 'c');
    state = state.apply(state.tr.insert(0, p('new')));
    expect(selected(state)).toEqual(['b', 'c']);
    state = run(state, deleteBlocks);
    expect(caret(state)).toBe('a|');
    undo(state, (tr) => { state = state.apply(tr); });
    expect(selected(state)).toEqual(['b', 'c']);
  });

  it('becomes a cursor when its blocks are gone', () => {
    const state = blocks(doc(p('a'), p('b')), 'b');
    const next = state.apply(state.tr.delete(3, 6));
    expect(next.selection).toBeInstanceOf(TextSelection);
  });

  it('can be written down and read again', () => {
    const state = blocks(nested, 'one', 'b');
    const again = Selection.fromJSON(state.doc, JSON.parse(JSON.stringify(state.selection)));
    expect(again.eq(state.selection)).toBe(true);
  });
});

describe('moving', () => {
  it('moves past the block beside it and keeps the cursor in the text', () => {
    const state = run(cursor(doc(p('one'), h1('two'), p('three')), 'wo'), moveUp);
    expectDoc(state, doc(h1('two'), p('one'), p('three')));
    expect(caret(state)).toBe('t|wo');
    expectDoc(run(run(state, moveDown), moveDown), doc(p('one'), p('three'), h1('two')));
  });

  it('moves an item with everything under it', () => {
    const document = doc(ul(li('a'), li('b', ul(li('b1'))), li('c')));
    expectDoc(run(cursor(document, 'b'), moveUp), doc(ul(li('b', ul(li('b1'))), li('a'), li('c'))));
    expectDoc(run(cursor(document, 'b'), moveDown), doc(ul(li('a'), li('c'), li('b', ul(li('b1'))))));
  });

  it('moves several blocks as one, and they stay selected', () => {
    const state = run(blocks(doc(p('a'), p('b'), hr(), p('c')), 'b', 'c'), moveUp);
    expectDoc(state, doc(p('b'), hr(), p('c'), p('a')));
    expect(selected(state)).toEqual(['b', '', 'c']);
    expect(run(state, moveUp)).toBe(null);
  });

  it('moves a nested item out at the edge of what it is in', () => {
    const document = doc(ul(li('a', ul(li('a1'), li('a2'))), li('b')));
    expectDoc(run(cursor(document, 'a1'), moveUp), doc(ul(li('a1'), li('a', ul(li('a2'))), li('b'))));
    expectDoc(run(cursor(document, 'a2'), moveDown), doc(ul(li('a', ul(li('a1'))), li('a2'), li('b'))));
  });

  it('leaves no empty list behind', () => {
    const document = doc(ul(li('a', ul(li('only'))), li('b')));
    expectDoc(run(cursor(document, 'only'), moveDown), doc(ul(li('a'), li('only'), li('b'))));
  });

  it('takes an item out of its list as a list of one', () => {
    const document = doc(p('top'), ul(li('a'), li('b')));
    expectDoc(run(cursor(document, 'a'), moveUp), doc(ul(li('a')), p('top'), ul(li('b'))));
  });

  it('splits a list for a paragraph, and joins it again when that leaves', () => {
    const document = doc(ul(li('a'), li('b')), p('text'));
    const state = run(cursor(document, 'text'), moveUp);
    expectDoc(state, doc(ul(li('a')), p('text'), ul(li('b'))));
    expectDoc(run(state, moveUp), doc(p('text'), ul(li('a'), li('b'))));
  });

  it('keeps items of another kind of list apart', () => {
    const document = doc(ul(li('a'), li('b')), todos(todo('done')));
    expectDoc(run(cursor(document, 'done'), moveUp), doc(ul(li('a')), todos(todo('done')), ul(li('b'))));
  });

  it('steps out of a quote, but its first line takes the quote along', () => {
    const document = doc(p('x'), quote(p('first'), p('second')), p('y'));
    expectDoc(run(cursor(document, 'second'), moveDown), doc(p('x'), quote(p('first')), p('second'), p('y')));
    expectDoc(run(cursor(document, 'first'), moveUp), doc(quote(p('first'), p('second')), p('x'), p('y')));
  });

  it('leaves an empty line where a toggle would have none', () => {
    const document = doc(toggle('title', p('only')));
    expectDoc(run(cursor(document, 'only'), moveDown), doc(toggle('title', p()), p('only')));
  });

  it('drops into quotes and items, and between the items of a list', () => {
    const document = doc(p('text'), quote(p('q')), ul(li('a'), li('b')));
    const state = blocks(document, 'text');
    const end = text => find(document, text) + 2;
    expectDoc(run(state, moveBlocksTo(end('q'))), doc(quote(p('q'), p('text')), ul(li('a'), li('b'))));
    expectDoc(run(state, moveBlocksTo(end('a'))), doc(quote(p('q')), ul(li('a', p('text')), li('b'))));
    expectDoc(run(state, moveBlocksTo(end('a') + 1)), doc(quote(p('q')), ul(li('a')), p('text'), ul(li('b'))));
  });

  it('does nothing at its own place, inside itself, or where it does not fit', () => {
    const document = doc(ul(li('a', p('in a')), li('b')), table('x'));
    const state = blocks(document, 'a');
    const { pos, end } = state.selection.blocks[0];
    expect(run(state, moveBlocksTo(pos))).toBe(null);
    expect(run(state, moveBlocksTo(end))).toBe(null);
    expect(run(state, moveBlocksTo(0))).toBe(null);
    expect(run(state, moveBlocksTo(find(document, 'in a') - 1))).toBe(null);
    expect(run(state, moveBlocksTo(find(document, 'x') - 2))).toBe(null);
  });

  it('is one undo step, each time', () => {
    const document = doc(p('one'), p('two'), p('three'));
    let state = run(run(cursor(document, 'three'), moveUp), moveUp);
    undo(state, (tr) => { state = state.apply(tr); });
    expectDoc(state, doc(p('one'), p('three'), p('two')));
    undo(state, (tr) => { state = state.apply(tr); });
    expectDoc(state, document);
    expect(caret(state)).toBe('|three');
  });
});

describe('duplicating', () => {
  it('puts the copy below, in the same place of the text', () => {
    const state = run(cursor(doc(p('one'), p('two')), 'ne'), duplicateBlocks);
    expectDoc(state, doc(p('one'), p('one'), p('two')));
    expect(caret(state)).toBe('o|ne');
    expect(state.selection.head).toBe(7);
  });

  it('copies an item with what is under it, as another item', () => {
    const document = doc(ul(li('a', ul(li('a1'))), li('b')));
    const state = run(blocks(document, 'a'), duplicateBlocks);
    expectDoc(state, doc(ul(li('a', ul(li('a1'))), li('a', ul(li('a1'))), li('b'))));
    expect(selected(state)).toEqual(['aa1']);
    expect(state.selection.blocks[0].pos).toBeGreaterThan(1);
  });

  it('copies several blocks, a list among them, and a table from inside it', () => {
    const document = doc(p('x'), ul(li('a'), li('b')), p('y'));
    expectDoc(
      run(blocks(document, 'x', 'a'), duplicateBlocks),
      doc(p('x'), ul(li('a')), p('x'), ul(li('a'), li('b')), p('y')),
    );
    expectDoc(run(cursor(doc(table('c')), 'c'), duplicateBlocks), doc(table('c'), table('c')));
  });
});

describe('deleting', () => {
  it('leaves the cursor at the end of the block before, or in the next one', () => {
    const document = doc(p('one'), p('two'), p('three'));
    expect(caret(run(blocks(document, 'two'), deleteBlocks))).toBe('one|');
    expect(caret(run(blocks(document, 'one'), deleteBlocks))).toBe('|two');
  });

  it('leaves an empty line when that was everything', () => {
    const state = run(blocks(doc(ul(li('a'), li('b')), p('c')), 'a', 'c'), deleteBlocks);
    expectDoc(state, doc(p()));
    expect(caret(state)).toBe('|');
  });

  it('takes the list with its last item and joins the lists around a block', () => {
    expectDoc(run(blocks(doc(p('x'), ul(li('a')), p('y')), 'a'), deleteBlocks), doc(p('x'), p('y')));
    const state = run(blocks(doc(ul(li('a')), p('x'), ul(li('b'))), 'x'), deleteBlocks);
    expectDoc(state, doc(ul(li('a'), li('b'))));
    expect(caret(state)).toBe('a|');
  });

  it('never lands on a divider, which the next key would replace', () => {
    const state = run(blocks(doc(p('a'), hr(), p('b')), 'b'), deleteBlocks);
    expect(caret(state)).toBe('a|');
  });
});

describe('adding a line', () => {
  it('goes below or above, as an item in a list', () => {
    const document = doc(p('x'), ul(li('a', p('in a')), li('b')));
    const state = cursor(document, 'x');
    expectDoc(run(state, addLine(0)), doc(p('x'), p(), ul(li('a', p('in a')), li('b'))));
    expectDoc(run(state, addLine(0, { above: true })), doc(p(), p('x'), ul(li('a', p('in a')), li('b'))));
    const below = run(state, addLine(find(document, 'a')));
    expectDoc(below, doc(p('x'), ul(li('a', p('in a')), li(''), li('b'))));
    expect(caret(below)).toBe('|');
  });

  it('gives a to-do that is not done', () => {
    const document = doc(todos(todo('a')));
    const state = run(cursor(document, 'a'), addLine(find(document, 'a')));
    expect(state.doc.firstChild.lastChild.attrs.checked).toBe(false);
  });

  it('uses the line itself when that is empty', () => {
    const state = run(cursor(doc(p('x'), p()), 'x'), addLine(3));
    expectDoc(state, doc(p('x'), p()));
    expect(state.selection.head).toBe(4);
  });
});

describe('a selection of blocks in other hands', () => {
  const document = doc(p('x'), ul(li('a'), li('b')), p('y'));

  it('is copied whole, items in a list of their own', () => {
    const { content, openStart } = blocks(document, 'x', 'a').selection.content();
    expect(openStart).toBe(0);
    expect(String(content)).toBe(`<${p('x')}, ${ul(li('a'))}>`);
  });

  it('keeps its blocks when something is pasted, below them', () => {
    const state = blocks(document, 'x');
    const pasted = new Slice(Fragment.from(p('new')), 1, 1);
    const next = state.apply(state.tr.replaceSelection(pasted));
    expectDoc(next, doc(p('x'), p('new'), ul(li('a'), li('b')), p('y')));
    expect(caret(next)).toBe('new|');
    expectDoc(
      state.apply(state.tr.replaceSelectionWith(schema.text('new'))),
      doc(p('x'), p('new'), ul(li('a'), li('b')), p('y')),
    );
  });

  it('is removed by a plain delete', () => {
    const state = blocks(document, 'x', 'a');
    expectDoc(state.apply(state.tr.deleteSelection()), doc(ul(li('b')), p('y')));
  });
});
