import {
  openEditor, readsAs, renderView, rewrite, select,
} from '../../testing';
import lists from './index';
import { mountTodos, tick } from './ticking';
import listsView from './view';

const features = [lists];
const reads = markdown => readsAs(markdown, features);
const view = (markdown, env) => renderView(markdown, [listsView], env);

/**
 * `edit('- a|b', act)` puts the cursor at the bar, or selects between two of
 * them, runs `act` and returns the markdown with the bar where the cursor is.
 */
function edit(marked, act, options) {
  const opened = openEditor(marked, features, options);
  const { editor } = opened;
  const bars = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    Array.from(node.text).forEach((char, i) => { if (char === '|') bars.push(pos + i); });
  });
  const { tr } = editor.state;
  bars.slice().reverse().forEach(pos => tr.delete(pos, pos + 1));
  // Not an edit to undo.
  editor.view.dispatch(tr.setMeta('addToHistory', false));
  const [from, to = from + 1] = bars;
  if (bars.length) editor.commands.setTextSelection({ from, to: to - 1 });
  act({ ...opened, press: (key, modifiers) => opened.press(key, modifiers) });
  editor.state.doc.check();
  const markdown = editor.markdown.get();
  if (editor.state.selection.empty && editor.state.selection.$from.parent.isTextblock) {
    editor.view.dispatch(editor.state.tr.insertText('|'));
  }
  const withCursor = editor.markdown.get();
  opened.destroy();
  return { markdown, withCursor };
}

const keys = (...names) => ({ press, type }) => names.forEach((name) => {
  if (name === 'Shift-Tab') press('Tab', { shiftKey: true });
  else if (name === 'Mod-Enter') press('Enter', { ctrlKey: true });
  else if (/^(Enter|Tab|Backspace|Delete)$/.test(name)) press(name);
  else type(name);
});

const after = (marked, ...names) => edit(marked, keys(...names)).withCursor;

const turnInto = (marked, id) => edit(marked, ({ editor }) => {
  const block = lists.blocks.find(each => each.id === id);
  block.command(editor.chain().focus().toText(), editor).run();
}).markdown;

describe('markdown', () => {
  it.each([
    ['bullets', '- a\n- b'],
    ['numbers from their start', '3. a\n4. b'],
    ['two and three digits', '99. a\n100. b\n     - c'],
    ['to-dos', '- [ ] a\n- [x] b'],
    ['a mix, side by side', '- a\n- [ ] b\n- c'],
    ['a nested mix', '- a\n  1. b\n     - [x] c\n     - d\n  2. e\n- [ ] f'],
    ['a list under a to-do', '- [ ] a\n  - b\n  - [x] c'],
    ['empty items', '-\n- [ ]\n- [x]\n- a\n\n1.\n2. b'],
    ['several blocks', '- a\n\n  b\n\n  > c\n\n  ## d\n\n  - e'],
    ['a blank paragraph in an item', '- a\n\n\n\n  b'],
    ['nested numbers that do not start at 1', '- a\n\n  3. b'],
    ['a heading first', '- # a\n- b'],
    ['a quote first', '- > a\n- b'],
    ['a divider first', '-\n  ---\n- b'],
    ['a list first', '-\n  - a'],
    ['lists in a quote', '> - [ ] a\n>   1. b\n> - [x] c'],
    ['two lists of one kind', '- a\n\n* b\n\n1. c\n\n1) d'],
    ['two to-do lists', '- [ ] a\n\n* [x] b'],
    ['a literal box', '- \\[ \\] a\n- [ ] [ ] b'],
    ['a box in a numbered list, which is text', '1. [ ] a'],
    ['line breaks', '- a\n  b\n- [ ] c\n  d'],
  ])('%s are written as they were', (name, markdown) => {
    expect(rewrite(markdown, features)).toBe(markdown);
  });

  it.each([
    ['* a\n* b', '- a\n- b'],
    ['1) a\n2) b', '1. a\n2. b'],
    ['1. a\n1. b\n1. c', '1. a\n2. b\n3. c'],
    ['- a\n\n- b\n\n- c', '- a\n- b\n- c'],
    ['- [X] a', '- [x] a'],
    ['-   a\n\n    b', '- a\n\n  b'],
  ])('%j becomes %j once it is edited', (before, wanted) => {
    expect(rewrite(before, features)).toBe(wanted);
    expect(reads(wanted)).toBe(reads(before));
  });

  it('leaves a list alone while something else is edited', () => {
    const list = '*   a\n\n*   [X] b\n\n    1) c\n+ d';
    const { markdown } = edit(`${list}\n\nend|`, ({ type }) => type('!'));
    expect(markdown).toBe(`${list}\n\nend!`);
  });

  it('gives every item a line of text to write in', () => {
    expect(reads('- - a')).toBe('doc(bulletList(listItem(paragraph, bulletList(listItem(paragraph("a"))))))');
    expect(reads('- [ ]')).toBe('doc(taskList(taskItem(paragraph)))');
  });

  it('splits a mixed list by kind', () => {
    expect(reads('- a\n- [ ] b\n- [x] c\n- d')).toBe('doc(bulletList(listItem(paragraph("a"))), '
      + 'taskList(taskItem(paragraph("b")), taskItem(paragraph("c"))), '
      + 'bulletList(listItem(paragraph("d"))))');
  });

  it.each(['- [ ]a', '- [y] a', '- []', 'a [ ] b', '- a [ ] b'])('does not see a to-do in %j', (markdown) => {
    expect(reads(markdown)).not.toContain('taskItem');
    expect(view(markdown)).not.toContain('checkbox');
  });

  it.each(['[ ] a', '[x] a', '- a', '1. a', '# a', '> a', '[ ]', 'a\n===', 'a\n- b', '+'])('keeps %j as text in an item', (text) => {
    ['bulletList', 'orderedList', 'taskList'].forEach((listName) => {
      const item = listName === 'taskList' ? 'taskItem' : 'listItem';
      const { editor, destroy } = openEditor('', features);
      const content = text.split('\n').reduce((nodes, line) => (
        nodes.concat(nodes.length ? { type: 'hardBreak' } : [], { type: 'text', text: line })
      ), []);
      editor.commands.setContent({
        type: 'doc',
        content: [{ type: listName, content: [{ type: item, content: [{ type: 'paragraph', content }] }] }],
      });
      const written = editor.markdown.serialize(editor.state.doc);
      const wanted = editor.state.doc.firstChild.toString();
      destroy();
      expect(reads(written)).toBe(`doc(${wanted})`);
    });
  });
});

describe('blocks no markdown makes, but an editor does', () => {
  const p = text => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) });
  const bullets = (...content) => ({ type: 'bulletList', content: [{ type: 'listItem', content }] });
  const quote = { type: 'blockquote', content: [p()] };
  const write = (...content) => {
    const { editor, destroy } = openEditor('', features);
    const markdown = editor.markdown.serialize(editor.schema.nodeFromJSON({ type: 'doc', content }));
    destroy();
    return markdown;
  };

  it('writes an item from its first line with text', () => {
    // As `-` with the text below, `[ ]` would be a box.
    expect(write(bullets(p(), p('[ ] a')))).toBe('- \\[ \\] a');
    expect(write(bullets(p(), p(), p('a'), p('b')))).toBe('- a\n\n  b');
    expect(write(bullets(p(), p()))).toBe('-');
  });

  it('keeps a lone marker away from the text above, or it is a heading', () => {
    const markdown = write(bullets(p('a'), bullets(bullets(p('b')))));
    expect(markdown).toBe('- a\n\n  -\n    - b');
    expect(reads(markdown)).not.toContain('heading');
  });

  it('adds no blank line below an empty quote', () => {
    expect(reads(write(bullets(p('a'), quote, p('b')))))
      .toBe('doc(bulletList(listItem(paragraph("a"), blockquote(paragraph), paragraph("b"))))');
  });
});

describe('the view', () => {
  it('shows a to-do as a named checkbox beside its text', () => {
    const html = view('- [x] a **b** "c"\n  - d', { interactive: true });
    const root = document.createElement('div');
    root.innerHTML = html;
    const item = root.querySelector('ul.rn-md-todos > li.rn-md-todo');
    const box = item.querySelector('input');
    expect(box.type).toBe('checkbox');
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(false);
    expect(box.getAttribute('aria-label')).toBe('a b "c"');
    expect(item.querySelector('.rn-md-todo__body > p').textContent).toBe('a b "c"');
    expect(item.querySelector('.rn-md-todo__body > ul > li').textContent.trim()).toBe('d');
  });

  it('disables the boxes when nothing can be ticked', () => {
    expect(view('- [ ] a')).toMatch(/<input[^>]* disabled>/);
    expect(view('- [ ] a', { interactive: true })).not.toContain('disabled');
  });

  it('never lets a label break out of its attribute', () => {
    const root = document.createElement('div');
    root.innerHTML = view('- [ ] "><img src=x onerror=alert(1)>', { interactive: true });
    expect(root.querySelector('img')).toBe(null);
    expect(root.querySelector('input').getAttribute('aria-label')).toBe('"><img src=x onerror=alert(1)>');
  });
});

describe('ticking in the view', () => {
  const mount = (source, { interactive = true, change = jest.fn() } = {}) => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    root.innerHTML = view(source, { interactive });
    const options = { source, interactive, change };
    const cleanup = mountTodos(root, options);
    const boxes = () => Array.from(root.querySelectorAll('input'));
    return {
      root, options, change, boxes, close: () => { if (cleanup) cleanup(); root.remove(); },
    };
  };

  const source = [
    'Notes with - [ ] in them', '', '- [ ] a', '  - [x] a1', '  - plain', '    1. n', '       - [ ] a2',
    '- [ ] [ ] twice', '', '> - [ ] quoted', '> - [X] done', '', '```', '- [ ] code', '```', '',
    '- - [ ] on one line', '- [ ]', '', '1. [ ] a number',
  ].join('\n');

  it('changes that one box and nothing else', () => {
    const { boxes, close } = mount(source);
    const count = boxes().length;
    close();
    expect(count).toBe(8);
    const changed = Array.from({ length: count }, (unused, i) => {
      const each = mount(source);
      each.boxes()[i].click();
      each.close();
      expect(each.change).toHaveBeenCalledTimes(1);
      const lines = each.change.mock.calls[0][0].split('\n');
      const before = source.split('\n');
      expect(lines).toHaveLength(before.length);
      const different = lines.map((line, at) => at).filter(at => lines[at] !== before[at]);
      expect(different).toHaveLength(1);
      return lines[different[0]];
    });
    expect(changed).toEqual([
      '- [x] a', '  - [ ] a1', '       - [x] a2', '- [x] [ ] twice', '> - [x] quoted', '> - [ ] done',
      '- - [x] on one line', '- [x]',
    ]);
  });

  it('adds up ticks made before the first one is saved', () => {
    const { boxes, change, options, close } = mount('- [ ] a\n- [ ] b');
    boxes()[0].click();
    boxes()[1].click();
    expect(change.mock.calls.map(([markdown]) => markdown)).toEqual(['- [x] a\n- [ ] b', '- [x] a\n- [x] b']);
    options.source = 'new\n- [ ] b';
    boxes()[1].click();
    expect(change).toHaveBeenLastCalledWith('new\n- [ ] b');
    close();
  });

  it('does nothing when the view is not interactive, or closed', () => {
    const quiet = mount('- [ ] a', { interactive: false });
    quiet.boxes()[0].click();
    quiet.boxes()[0].dispatchEvent(new Event('change', { bubbles: true }));
    expect(quiet.change).not.toHaveBeenCalled();
    quiet.close();
    const closed = mount('- [ ] a');
    const box = closed.boxes()[0];
    closed.close();
    box.click();
    expect(closed.change).not.toHaveBeenCalled();
  });

  it('keeps the line endings', () => {
    expect(tick('- [ ] a\r\n- [ ] b\r\n', 1, true)).toBe('- [ ] a\r\n- [x] b\r\n');
    expect(tick('- [ ] a', 7, true)).toBe('- [ ] a');
  });
});

describe('typing a list', () => {
  it.each([
    ['- a', '- a|'], ['* a', '- a|'], ['+ a', '- a|'], ['1. a', '1. a|'], ['3) a', '3. a|'],
    ['[] a', '- [ ] a|'], ['[ ] a', '- [ ] a|'], ['[x] a', '- [x] a|'], ['- [ ] a', '- [ ] a|'],
    ['- [x] a', '- [x] a|'],
  ])('%s makes one', (text, wanted) => {
    expect(after('', text)).toBe(wanted);
  });

  it.each(['2024. a', 'a - b', '-a', '[y] a'])('%s stays text', (text) => {
    const { editor, type, destroy } = openEditor('', features);
    type(text);
    expect(editor.state.doc.firstChild.type.name).toBe('paragraph');
    expect(editor.state.doc.firstChild.textContent).toBe(text);
    destroy();
  });

  it('stays text in a heading', () => {
    expect(after('# |a', '- ')).toBe('# - |a');
  });

  it('joins the lists of its kind on both sides', () => {
    expect(after('- a\n\n|b\n\n- c', '- ')).toBe('- a\n- |b\n- c');
    expect(after('5. a\n\n|b\n\n1. c', '1. ')).toBe('5. a\n6. |b\n7. c');
  });

  it('does not join lists of another kind', () => {
    expect(after('- a\n\n|b', '[] ')).toBe('- a\n- [ ] |b');
  });

  it('gives back what was typed on undo', () => {
    const { markdown } = edit('- a\n\n|b', ({ editor, type }) => {
      type('- ');
      expect(editor.markdown.get()).toBe('- a\n- b');
      editor.commands.undo();
      expect(editor.state.doc.child(1).textContent).toBe('- b');
      editor.commands.undo();
    });
    expect(markdown).toBe('- a\n\nb');
  });
});

describe('Enter', () => {
  it.each([
    ['starts a new item', '- a|', '- a\n- |'],
    ['splits the text', '- a|b', '- a\n- |b'],
    ['at the start puts an item above', '- |a', '-\n- |a'],
    ['numbers on', '1. a|\n2. b', '1. a\n2. |\n3. b'],
    ['makes an unticked to-do', '- [x] a|b', '- [x] a\n- [ ] |b'],
    ['leaves the tick with the text', '- [x] |a', '- [ ]\n- [x] |a'],
    ['above nested items starts one of those', '- a|\n  - b', '- a\n  - |\n  - b'],
    ['before the end keeps nested items with the second half', '- a|b\n  - c', '- a\n- |b\n  - c'],
    ['in an empty nested item outdents', '- a\n  - b\n  - |', '- a\n  - b\n- |'],
    ['takes the kind of the list it goes to', '- [ ] a\n  - b\n  - |', '- [ ] a\n  - b\n- [ ] |'],
    ['in an empty item leaves the list', '- a\n- |', '- a\n\n|'],
    ['in the middle splits the list', '- a\n- |\n- b', '- a\n\n|\n\n- b'],
    ['replaces what is selected', '- a|b\n- c|d', '- a\n- |d'],
  ])('%s', (name, marked, wanted) => {
    expect(after(marked, 'Enter')).toBe(wanted);
  });

  it('writes on in the same style', () => {
    expect(after('- **a|**', 'Enter', 'b')).toBe('- **a**\n- **b|**');
  });

  it('starts a new item from a second paragraph once that is left empty', () => {
    expect(after('- a\n\n  b|', 'Enter', 'c')).toBe('- a\n\n  b\n\n  c|');
    expect(after('- a\n\n  b|', 'Enter', 'Enter', 'c')).toBe('- a\n\n  b\n- c|');
  });
});

describe('Backspace and Delete', () => {
  it.each([
    ['an item becomes text', '- a\n- |b\n- c', '- a\n\n|b\n\n- c'],
    ['a to-do becomes text', '- [x] |a', '|a'],
    ['a nested item becomes text of its parent', '- a\n  - |b', '- a\n\n  |b'],
    ['text joins the item above', '- a\n\n|b', '- a|b'],
    ['text joins the deepest last item', '- a\n  - [ ] b\n\n|c', '- a\n  - [ ] b|c'],
    ['an empty item goes', '- a\n- |', '- a\n\n|'],
  ])('Backspace: %s', (name, marked, wanted) => {
    expect(after(marked, 'Backspace')).toBe(wanted);
  });

  it('Backspace twice joins two items', () => {
    expect(after('- a\n- |b\n- c', 'Backspace', 'Backspace')).toBe('- a|b\n- c');
    expect(after('1. a\n2. |b\n3. c', 'Backspace', 'Backspace')).toBe('1. a|b\n2. c');
  });

  it.each([
    ['the next item', '- a|\n- b\n- c', '- a|b\n- c'],
    ['and its nested items', '- a|\n- b\n  - c\n- d', '- a|b\n  - c\n- d'],
    ['the first nested item', '- a|\n  - b\n    - c\n  - d\n- e', '- a|b\n  - c\n  - d\n- e'],
    ['an item further out, whose items stay where they are', '- a\n  - b|\n- c\n  - d\n- e', '- a\n  - b|c\n  - d\n- e'],
    ['a to-do below a bullet', '- a|\n- [ ] b\n  - c\n- [ ] d', '- a|b\n  - c\n- [ ] d'],
    ['a list below text', 'a|\n\n- b\n  - c\n- d', 'a|b\n\n- c\n- d'],
    ['text below a list', '- a|\n\nb', '- a|b'],
  ])('Delete joins %s', (name, marked, wanted) => {
    expect(after(marked, 'Delete')).toBe(wanted);
  });
});

describe('Tab', () => {
  it.each([
    ['goes under the item above', '- a\n- |b\n- c', '- a\n  - |b\n- c'],
    ['joins what is there', '- a\n  - x\n- |b', '- a\n  - x\n  - |b'],
    ['takes nested items along', '- a\n- |b\n  - c', '- a\n  - |b\n    - c'],
    ['goes under an item of another kind', '- a\n- [x] |b\n- [ ] c', '- a\n  - [x] |b\n- [ ] c'],
    ['does nothing to the first item', '- |a\n- b', '- |a\n- b'],
    ['renumbers', '1. a\n2. |b\n3. c', '1. a\n   1. |b\n2. c'],
  ])('%s', (name, marked, wanted) => {
    expect(after(marked, 'Tab')).toBe(wanted);
  });

  it.each([
    ['goes below its parent', '- a\n  - |b\n- c', '- a\n- |b\n- c'],
    ['keeps what follows below it', '- a\n  - |b\n  - c\n- d', '- a\n- |b\n  - c\n- d'],
    ['keeps text that follows too', '- a\n  - |b\n\n  c', '- a\n- |b\n\n  c'],
    ['stays what it is', '- a\n  - [x] |b\n- c', '- a\n- [x] |b\n- c'],
    ['does nothing at the outside', '- |a', '- |a'],
  ])('with Shift %s', (name, marked, wanted) => {
    expect(after(marked, 'Shift-Tab')).toBe(wanted);
  });

  it('moves all the selected items, and back', () => {
    expect(edit('- a\n- |b\n- [ ] c|\n- d', keys('Tab')).markdown).toBe('- a\n  - b\n  - [ ] c\n- d');
    expect(edit('- a\n- |b\n- [ ] c|\n- d', keys('Tab', 'Shift-Tab')).markdown).toBe('- a\n- b\n- [ ] c\n- d');
  });

  it('outdents items of two lists, where the first splits the list of the second', () => {
    const { markdown } = edit('- a\n  - [ ] b\n    - |c\n  - [ ] d|', keys('Shift-Tab'));
    expect(markdown).toBe('- a\n  - [ ] b\n  - c\n- [ ] d');
  });

  it('is taken in a list even when there is nothing to do, and nowhere else', () => {
    edit('- |a', ({ press, changes }) => {
      changes.length = 0;
      expect(press('Tab').defaultPrevented).toBe(true);
      expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
      expect(changes).toEqual([]);
    });
    edit('|a\n\n- b', ({ press }) => {
      expect(press('Tab').defaultPrevented).toBe(false);
      expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    });
  });

  it('is one step to undo', () => {
    const { markdown } = edit('- a\n- |b\n- c|', ({ press, editor }) => {
      press('Tab');
      editor.commands.undo();
    });
    expect(markdown).toBe('- a\n- b\n- c');
  });
});

describe('Mod-Enter', () => {
  it.each([
    ['ticks', '- [ ] |a\n- [ ] b', '- [x] |a\n- [ ] b'],
    ['clears', '- [x] |a', '- [ ] |a'],
    ['ticks from a paragraph in the to-do', '- [ ] a\n\n  |b', '- [x] a\n\n  |b'],
    ['ticks the inner to-do', '- [ ] a\n  - [ ] |b', '- [ ] a\n  - [x] |b'],
  ])('%s', (name, marked, wanted) => {
    expect(after(marked, 'Mod-Enter')).toBe(wanted);
  });

  it('ticks all that are selected, then clears them', () => {
    expect(edit('- [ ] |a\n- [x] b\n- [ ] c|', keys('Mod-Enter')).markdown).toBe('- [x] a\n- [x] b\n- [x] c');
    expect(edit('- [ ] |a\n- [x] b\n- [ ] c|', keys('Mod-Enter', 'Mod-Enter')).markdown)
      .toBe('- [ ] a\n- [ ] b\n- [ ] c');
  });
});

describe('the box in the editor', () => {
  it('ticks its to-do and can be undone', () => {
    const { editor, changes, destroy } = openEditor('- [ ] a\n- [ ] b', features);
    editor.view.dom.querySelectorAll('input')[1].click();
    expect(changes).toEqual(['- [ ] a\n- [x] b']);
    editor.commands.undo();
    expect(editor.view.dom.querySelectorAll('input')[1].checked).toBe(false);
    destroy();
  });

  it('is called by its text, also after that changes', () => {
    const { editor, type, destroy } = openEditor('- [ ] Buy', features);
    const box = editor.view.dom.querySelector('input');
    expect(box.getAttribute('aria-label')).toBe('Buy');
    select(editor, 'Buy', { cursor: true });
    type(' milk');
    expect(box.getAttribute('aria-label')).toBe('Buy milk');
    destroy();
  });

  it('may be styled from outside without that counting as an edit', async () => {
    const { editor, changes, destroy } = openEditor('- [ ] a\n- [ ] b', features);
    editor.commands.setNodeSelection(1);
    const box = editor.view.dom.querySelector('input');
    box.setAttribute('style', 'caret-color: red');
    await new Promise(resolve => setTimeout(resolve));
    expect(editor.state.selection.node.type.name).toBe('taskItem');
    expect(editor.view.dom.querySelector('input')).toBe(box);
    expect(changes).toEqual([]);
    destroy();
  });
});

describe('turning blocks into lists', () => {
  it('makes one list of several paragraphs', () => {
    expect(turnInto('|a\n\nb\n\nc|', 'bulletList')).toBe('- a\n- b\n- c');
    expect(turnInto('|a\n\n## b\n\nc|', 'orderedList')).toBe('1. a\n2. b\n3. c');
    expect(turnInto('a\n\n|b\n\nc|\n\nd', 'todo')).toBe('a\n\n- [ ] b\n- [ ] c\n\nd');
  });

  it('changes a nested item where it is', () => {
    expect(turnInto('- a\n  - |b\n  - c\n- d', 'todo')).toBe('- a\n  - [ ] b\n  - c\n- d');
    expect(turnInto('- a\n- |b\n  - c\n- d', 'orderedList')).toBe('- a\n\n1. b\n   - c\n\n- d');
  });

  it('changes items and text together', () => {
    expect(turnInto('|a\n\n- b\n- [x] c|', 'bulletList')).toBe('- a\n- b\n- c');
  });

  it('is undone in one step', () => {
    const { markdown } = edit('|a\n\n- b\n  - c|', ({ editor }) => {
      lists.blocks[2].command(editor.chain().focus().toText(), editor).run();
      expect(editor.markdown.get()).toBe('- [ ] a\n- [ ] b\n  - [ ] c');
      editor.commands.undo();
    });
    expect(markdown).toBe('a\n\n- b\n  - c');
  });

  it('works from the keyboard', () => {
    [['4', '- [ ] a'], ['5', '- a'], ['6', '1. a']].forEach(([key, wanted]) => {
      const { markdown } = edit('|a', ({ press }) => press(key, { ctrlKey: true, altKey: true }));
      expect(markdown).toBe(wanted);
    });
  });

  it('knows each kind by its item and list', () => {
    const { editor, destroy } = openEditor('- a\n- [ ] b\n\n1. c', features);
    const { doc } = editor.state;
    const found = [];
    doc.forEach(list => lists.blocks
      .filter(({ matches }) => matches(list.firstChild, list))
      .forEach(({ id }) => found.push(id)));
    expect(found).toEqual(['bulletList', 'todo', 'orderedList']);
    destroy();
  });
});

describe('placeholders', () => {
  const placeholderOf = (marked, ...names) => {
    let text = null;
    edit(marked, (opened) => {
      keys(...names)(opened);
      const empty = opened.editor.view.dom.querySelector('.is-empty');
      text = empty && empty.getAttribute('data-placeholder');
    }, { placeholder: 'Write a note' });
    return text;
  };

  it('say what the empty item is', () => {
    expect(placeholderOf('- [ ] a|', 'Enter')).toBe('To-do');
    expect(placeholderOf('1. a|', 'Enter')).toBe('List');
    expect(placeholderOf('', '- ')).toBe('List');
    expect(placeholderOf('- [ ]')).toBe('To-do');
  });

  it('are gone with the item', () => {
    expect(placeholderOf('- [ ] a|', 'Enter', 'Enter')).toBe('');
    expect(placeholderOf('', '- ', 'Backspace')).toBe('Write a note');
    expect(placeholderOf('- a|')).toBe(null);
  });
});
