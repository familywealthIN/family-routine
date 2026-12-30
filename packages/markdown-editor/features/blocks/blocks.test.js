/** Keys, turning blocks into other kinds, copying, and what the menu lists. */
import { BulletList, ListItem } from '@tiptap/extension-list';
import { TextSelection } from '@tiptap/pm/state';
import { openEditor, select } from '../../testing';
import { BlockSelection } from './BlockSelection';
import { toMarkdown, turnBlocksInto } from './actions';
import { selectBlock } from './commands';
import extensions, { blocksKey } from './extension';
import { menuItems } from './menuItems';

/** Stands in for the real lists, which are another feature's. */
const lists = {
  name: 'fakeLists',
  extensions: () => [BulletList, ListItem],
  tokens: { bullet_list: { block: 'bulletList' }, list_item: { block: 'listItem' } },
  nodes: {
    bulletList: (state, node) => state.renderContent(node),
    listItem: (state, node) => state.wrapBlock('  ', '- ', node, () => state.renderContent(node)),
  },
  gap: (previous, node) => (node.type.name === 'listItem' ? 1 : undefined),
  blocks: [{
    id: 'bulleted',
    title: 'Bulleted list',
    order: 21,
    turnInto: true,
    matches: node => node.type.name === 'listItem',
    command: chain => chain.wrapInList('bulletList'),
  }],
};

const MOD = { ctrlKey: true };
const MOD_SHIFT = { ctrlKey: true, shiftKey: true };
const MOD_ALT = { ctrlKey: true, altKey: true };

let opened = null;
afterEach(() => opened.destroy());

function open(value, options) {
  opened = openEditor(value, [lists, { name: 'blocks', extensions }], options);
  const { editor } = opened;
  return {
    ...opened,
    markdown: () => editor.markdown.get(),
    undo: () => editor.commands.undo(),
    kinds: editor.features.blocks,
    kind: id => editor.features.blocks.find(block => block.id === id),
    /** Selects the whole blocks from the one with `text` to the one with `to`. */
    pick(text, to = text) {
      const from = select(editor, text).from;
      selectBlock(from, select(editor, to).from)(editor.state, editor.view.dispatch);
    },
    selected: () => (editor.state.selection instanceof BlockSelection
      ? editor.state.selection.blocks.map(({ node }) => node.textContent) : null),
    /** The cursor as `before|after` in its line. */
    caret() {
      const { $head, empty } = editor.state.selection;
      expect(editor.state.selection).toBeInstanceOf(TextSelection);
      expect(empty).toBe(true);
      const { textContent } = $head.parent;
      return `${textContent.slice(0, $head.parentOffset)}|${textContent.slice($head.parentOffset)}`;
    },
  };
}

describe('Escape', () => {
  const heard = (press) => {
    const reached = [];
    const listen = event => reached.push(event.key);
    document.addEventListener('keydown', listen);
    const event = press();
    document.removeEventListener('keydown', listen);
    return { isPrevented: event.defaultPrevented, isHeard: reached.length > 0 };
  };

  it('selects the block and keeps the key; the next one is left to the host', () => {
    const { editor, press, selected } = open('one\n\ntwo');
    select(editor, 'two', { cursor: true });
    expect(heard(() => press('Escape'))).toEqual({ isPrevented: true, isHeard: false });
    expect(selected()).toEqual(['two']);
    expect(heard(() => press('Escape'))).toEqual({ isPrevented: false, isHeard: true });
    expect(selected()).toEqual(['two']);
  });

  it('goes straight to the host in the compact editor', () => {
    const { editor, press, selected } = open('one', { variant: 'compact' });
    select(editor, 'one', { cursor: true });
    expect(heard(() => press('Escape'))).toEqual({ isPrevented: false, isHeard: true });
    expect(selected()).toBe(null);
  });

  it('is not for the host while an input method uses it', () => {
    const { editor, press, selected } = open('one');
    select(editor, 'one', { cursor: true });
    expect(heard(() => press('Escape', { isComposing: true })).isHeard).toBe(false);
    expect(selected()).toBe(null);
  });
});

describe('keys on selected blocks', () => {
  it('Enter goes back to where the cursor was', () => {
    const { editor, press, caret } = open('one two');
    select(editor, 'one', { cursor: true });
    press('Escape');
    press('Enter');
    expect(caret()).toBe('one| two');
  });

  it('Enter on a line, which has no text, writes on below it', () => {
    const { press, type, markdown, editor } = open('one\n\n---\n\ntwo');
    select(editor, 'one', { cursor: true });
    press('Escape');
    press('ArrowDown');
    press('Enter');
    type('new');
    expect(markdown()).toBe('one\n\n---\n\nnew\n\ntwo');
  });

  it('Arrows move, with Shift they extend, and Backspace removes', () => {
    const { editor, press, selected, markdown, caret, undo } = open('one\n\ntwo\n\nthree\n\nfour');
    select(editor, 'one', { cursor: true });
    press('Escape');
    press('ArrowDown');
    expect(selected()).toEqual(['two']);
    press('ArrowDown', { shiftKey: true });
    expect(selected()).toEqual(['two', 'three']);
    press('Backspace');
    expect(markdown()).toBe('one\n\nfour');
    expect(caret()).toBe('one|');
    undo();
    expect(markdown()).toBe('one\n\ntwo\n\nthree\n\nfour');
    expect(selected()).toEqual(['two', 'three']);
  });

  it('Left and Right leave to the ends of the text', () => {
    const { press, caret, pick } = open('one\n\ntwo\n\nthree');
    pick('one', 'two');
    press('ArrowLeft');
    expect(caret()).toBe('|one');
    pick('one', 'two');
    press('ArrowRight');
    expect(caret()).toBe('two|');
  });

  it('keys at the edge do nothing rather than move a hidden cursor', () => {
    const { press, pick, selected } = open('one\n\ntwo');
    pick('one');
    expect(press('ArrowUp').defaultPrevented).toBe(true);
    expect(selected()).toEqual(['one']);
  });

  it('typing adds to the text and replaces nothing', () => {
    const { editor, press, type, markdown } = open('one\n\ntwo');
    select(editor, 'two', { cursor: true });
    press('Escape');
    expect(press('!').defaultPrevented).toBe(false);
    type('!');
    expect(markdown()).toBe('one\n\ntwo!');
  });

  it('typing on a line, which has no text, does nothing', () => {
    const { editor, press, markdown } = open('one\n\n---');
    select(editor, 'one', { cursor: true });
    press('Escape');
    press('ArrowDown');
    expect(press('x').defaultPrevented).toBe(true);
    expect(markdown()).toBe('one\n\n---');
  });
});

describe('keys in the text', () => {
  it('Mod-d duplicates and Mod-Shift-arrows move, keeping the cursor in its place', () => {
    const { editor, press, markdown, caret, undo } = open('- one\n- two');
    select(editor, 'one', { cursor: true });
    press('ArrowDown', MOD_SHIFT);
    expect(markdown()).toBe('- two\n- one');
    expect(caret()).toBe('one|');
    press('d', MOD);
    expect(markdown()).toBe('- two\n- one\n- one');
    undo();
    undo();
    expect(markdown()).toBe('- one\n- two');
  });

  it('Mod-a takes the block first and then everything', () => {
    const { editor, press } = open('one\n\ntwo');
    const text = () => {
      const { from, to } = editor.state.selection;
      return editor.state.doc.textBetween(from, to, '/');
    };
    select(editor, 'two', { cursor: true });
    press('a', MOD);
    expect(text()).toBe('two');
    press('a', MOD);
    expect(text()).toBe('one/two');
  });

  it('Mod-/ asks for the menu', () => {
    const { editor, press } = open('one');
    const asked = [];
    editor.on('openBlockMenu', payload => asked.push(payload));
    expect(press('/', MOD).defaultPrevented).toBe(true);
    expect(asked).toEqual([{}]);
  });
});

describe('turning blocks into another kind', () => {
  it('turns every selected block, keeps them selected, and undoes in one step', () => {
    const { editor, kind, pick, selected, markdown, undo } = open('one\n\ntwo\n\nthree');
    pick('one', 'two');
    turnBlocksInto(editor, kind('heading1'));
    expect(markdown()).toBe('# one\n\n# two\n\nthree');
    expect(selected()).toEqual(['one', 'two']);
    turnBlocksInto(editor, kind('bulleted'));
    expect(markdown()).toBe('- one\n- two\n\nthree');
    expect(selected()).toEqual(['one', 'two']);
    undo();
    expect(markdown()).toBe('# one\n\n# two\n\nthree');
  });

  it('turns an item and leaves the ones around it', () => {
    const { editor, kind, pick, markdown } = open('- one\n- two\n- three');
    pick('two');
    turnBlocksInto(editor, kind('heading2'));
    expect(markdown()).toBe('- one\n\n## two\n\n- three');
  });

  it('turns the whole of a quote', () => {
    const { editor, kind, pick, markdown } = open('> one\n>\n> two\n\nthree');
    pick('one');
    turnBlocksInto(editor, kind('text'));
    expect(markdown()).toBe('one\n\ntwo\n\nthree');
  });

  it('works by shortcut, and a second press goes back to text', () => {
    const { press, pick, selected, markdown } = open('one\n\ntwo');
    pick('one', 'two');
    press('1', { ...MOD_ALT, code: 'Digit1', keyCode: 49 });
    expect(markdown()).toBe('# one\n\n# two');
    expect(selected()).toEqual(['one', 'two']);
    press('1', { ...MOD_ALT, code: 'Digit1', keyCode: 49 });
    expect(markdown()).toBe('one\n\ntwo');
  });
});

describe('copying as markdown', () => {
  it('writes the blocks as they are in the note', () => {
    const { editor, pick } = open('# One\n\n*two* and __three__\n\n- four\n- five\n\nend');
    pick('One', 'four');
    expect(toMarkdown(editor)).toBe('# One\n\n*two* and __three__\n\n- four');
    pick('five');
    expect(toMarkdown(editor)).toBe('- five');
  });
});

describe('the menu', () => {
  const list = (editor, options) => menuItems({
    state: editor.state, kinds: editor.features.blocks, query: '', page: 'main', isTouch: false, ...options,
  });
  const titles = items => items.map(item => item.title);

  it('greys out what does not apply', () => {
    const { editor, pick, press } = open('one\n\n---\n\ntwo');
    const greyed = () => list(editor).filter(item => item.disabled).map(item => item.id);
    pick('one');
    expect(greyed()).toEqual(['up']);
    press('ArrowDown');
    expect(greyed()).toEqual(['turn']);
    press('ArrowDown');
    expect(greyed()).toEqual(['down']);
  });

  it('finds actions and kinds by any of their words', () => {
    const { editor, pick } = open('one');
    pick('one');
    expect(titles(list(editor, { query: 'move' }))).toEqual(['Move up', 'Move down']);
    expect(titles(list(editor, { query: 'dow' }))).toEqual(['Move down']);
    expect(titles(list(editor, { query: 'h2' }))).toEqual(['Heading 2']);
    expect(titles(list(editor, { query: ' de' }))).toEqual(['Delete']);
    expect(list(editor, { query: 'xyz' })).toEqual([]);
    // A divider is inserted, nothing turns into one.
    expect(list(editor, { query: 'divider' })).toEqual([]);
  });

  it('checks the kind the blocks have, if it is one', () => {
    const { editor, pick } = open('# one\n\n# two\n\nthree');
    const checked = () => titles(list(editor, { page: 'turn' }).filter(item => item.active));
    pick('one', 'two');
    expect(checked()).toEqual(['Heading 1']);
    pick('two', 'three');
    expect(checked()).toEqual([]);
  });

  it('keeps the blocks tinted while it is open', () => {
    const { editor } = open('one');
    const isOpen = () => editor.view.dom.classList.contains('rn-md-block-menu-open');
    expect(isOpen()).toBe(false);
    editor.view.dispatch(editor.state.tr.setMeta(blocksKey, { isMenuOpen: true }));
    expect(isOpen()).toBe(true);
    editor.commands.insertContent('x');
    expect(isOpen()).toBe(true);
  });
});
