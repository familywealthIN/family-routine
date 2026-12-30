/* eslint-env jest */
import { Node } from '@tiptap/core';
import { openEditor, select } from '../testing';
import { blockAt, insertBlock, turnInto } from './blocks';

const run = (markdown, target, act, options) => {
  const opened = openEditor(markdown);
  select(opened.editor, target, options);
  const block = id => opened.editor.features.blocks.find(each => each.id === id);
  act(opened.editor, block);
  const result = opened.editor.markdown.get();
  opened.destroy();
  return result;
};

describe('turning blocks into others', () => {
  it('works from and to every core kind', () => {
    expect(run('one', 'one', (e, b) => turnInto(e, b('heading2')))).toBe('## one');
    expect(run('## one', 'one', (e, b) => turnInto(e, b('quote')))).toBe('> one');
    expect(run('> one', 'one', (e, b) => turnInto(e, b('text')))).toBe('one');
    expect(run('> one\n>\n> two', 'one', (e, b) => turnInto(e, b('heading1')))).toBe('# one\n\n> two');
  });

  it('takes the whole selection, in one undo step', () => {
    const { editor, destroy } = openEditor('a\n\n# b\n\n> c');
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 2 });
    turnInto(editor, editor.features.blocks.find(({ id }) => id === 'heading3'));
    expect(editor.markdown.get()).toBe('### a\n\n### b\n\n### c');
    editor.commands.undo();
    expect(editor.markdown.get()).toBe('a\n\n# b\n\n> c');
    destroy();
  });

  it('knows what a block is', () => {
    const { editor, destroy } = openEditor('a\n\n# b\n\n> c');
    const kind = (text) => {
      select(editor, text);
      return blockAt(editor.state.selection.$from, editor.features.blocks).id;
    };
    expect(['a', 'b', 'c'].map(kind)).toEqual(['text', 'heading1', 'quote']);
    destroy();
  });

  it('answers to its shortcut, and goes back on the second press', () => {
    const { editor, press, destroy } = openEditor('one');
    press('2', { ctrlKey: true, altKey: true });
    expect(editor.markdown.get()).toBe('## one');
    press('2', { ctrlKey: true, altKey: true });
    expect(editor.markdown.get()).toBe('one');
    destroy();
  });
});

describe('inserting blocks', () => {
  it('uses an empty line, and goes below one with text', () => {
    const { editor, destroy } = openEditor('');
    const block = id => editor.features.blocks.find(each => each.id === id);
    insertBlock(editor, block('heading1'));
    editor.commands.insertContent('T');
    insertBlock(editor, block('quote'));
    editor.commands.insertContent('Q');
    expect(editor.markdown.get()).toBe('# T\n\n> Q');
    destroy();
  });

  it('removes the text of the command first', () => {
    const { editor, destroy } = openEditor('note /hr');
    const range = select(editor, '/hr');
    insertBlock(editor, editor.features.blocks.find(({ id }) => id === 'divider'), { range });
    expect(editor.markdown.get()).toBe('note \n\n---'.replace(' \n', '\n'));
    destroy();
  });
});

describe('blocks that hold others', () => {
  const node = options => Node.create({ renderHTML: () => ['div', 0], ...options });
  /** A callout and a toggle, as far as the core can tell. */
  const holder = (name, content, command) => ({
    name,
    nodes: { [name]: (state, block) => state.wrapBlock(`${name} `, null, block, () => state.renderContent(block)) },
    extensions: () => [node({ name, group: 'block', content })],
    blocks: [{
      id: name, turnInto: true, matches: ({ type }) => type.name.startsWith(name), command,
    }],
  });
  const box = holder('box', 'block+', chain => chain.wrapIn('box'));
  const titled = holder('titled', 'titledLine block*', chain => chain);
  const [titledNode] = titled.extensions();
  titled.extensions = () => [titledNode, node({ name: 'titledLine', content: 'inline*' })];
  titled.nodes.titledLine = (state, title) => {
    state.renderText(title);
    state.closeBlock(title);
  };

  const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const quote = (...content) => ({ type: 'blockquote', content });
  const inBox = (...content) => ({ type: 'box', content });
  const inTitled = (title, ...content) => ({
    type: 'titled',
    content: [{ type: 'titledLine', content: title ? [{ type: 'text', text: title }] : [] }, ...content],
  });

  /** What `act` makes of `content` with `target` selected, without the last empty line. */
  const outcome = (content, target, act) => {
    const { editor, destroy } = openEditor('', [box, titled]);
    editor.commands.setContent({ type: 'doc', content });
    if (target) select(editor, target);
    else editor.commands.setTextSelection(2);
    act(editor, id => editor.features.blocks.find(each => each.id === id));
    const text = editor.state.doc.toString().replace(/, paragraph\)$/, ')');
    editor.state.doc.check();
    destroy();
    return text;
  };
  const toText = editor => editor.commands.toText();

  it('come apart from their first line, and keep what is in them', () => {
    expect(outcome([inBox(paragraph('a'), paragraph('b'))], 'a', toText))
      .toBe('doc(paragraph("a"), paragraph("b"))');
    expect(outcome([inTitled('a', paragraph('b'))], 'a', toText))
      .toBe('doc(paragraph("a"), paragraph("b"))');
    expect(outcome([inTitled('a')], 'a', toText)).toBe('doc(paragraph("a"))');
  });

  it('stay whole when another line in them becomes text', () => {
    expect(outcome([inBox(paragraph('a'), quote(paragraph('b')))], 'b', toText))
      .toBe('doc(box(paragraph("a"), paragraph("b")))');
    expect(outcome([quote(inBox(paragraph('a'), paragraph('b')))], 'b', toText))
      .toBe('doc(blockquote(box(paragraph("a"), paragraph("b"))))');
  });

  it('are left alone when turned into what they are', () => {
    expect(outcome([inTitled('a', paragraph('b'))], 'a', (e, b) => turnInto(e, b('titled'))))
      .toBe('doc(titled(titledLine("a"), paragraph("b")))');
  });

  it('take a new block on their empty first line, unless only text fits there', () => {
    const insert = id => (editor, block) => insertBlock(editor, block(id));
    expect(outcome([inBox({ type: 'paragraph' }, paragraph('b'))], '', insert('heading1')))
      .toBe('doc(box(heading, paragraph("b")))');
    expect(outcome([inTitled('', paragraph('b'))], '', insert('divider')))
      .toBe('doc(horizontalRule, paragraph("b"))');
  });
});
