import fs from 'fs';
import path from 'path';
import { undo } from '@tiptap/pm/history';
import {
  AllSelection, NodeSelection, TextSelection,
} from '@tiptap/pm/state';
import { openEditor, renderView, select } from '../../testing';
import wired from '../index';
import clipboard from './index';
import { optional, optionalView } from './fixtures/features';
import { insertSlice } from './insert';
import { looksLikeMarkdown } from './looksLikeMarkdown';
import { readText, toSlice } from './read';

const NAMES = ['lists', 'table', 'code', 'callout', 'toggle', 'media', 'toolbar', 'blocks'];
const [lists, table, code, callout, toggle, media, toolbar, blocks] = NAMES.map(optional);
const hasAll = [lists, table, code, callout, toggle, media, toolbar, blocks].every(Boolean);
/** What the app has, once the features are listed there. */
const everything = wired.includes(clipboard)
  ? wired.filter(feature => feature !== clipboard)
  : NAMES.map(optional).filter(Boolean);
/** For tests that need features another folder has to provide. */
const withFeatures = (...features) => (features.every(Boolean) ? describe : describe.skip);

const SHIFT = 16;
/** A letter, which markdown sees nothing in beside `**`. */
const CARET = 'ǀ';
let open = [];

afterEach(() => {
  open.forEach(each => each.destroy());
  open = [];
});

function start(markdown = '', features = []) {
  const opened = openEditor(markdown, [...features, clipboard]);
  open.push(opened);
  return opened.editor;
}

/** Takes the carets out of the text and selects from the first to the last. */
function startAt(markdown, features) {
  const editor = start(markdown, features);
  const found = [];
  const { state, view } = editor;
  state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (let i = node.text.indexOf(CARET); i >= 0; i = node.text.indexOf(CARET, i + 1)) found.push(pos + i);
  });
  const tr = state.tr.setMeta('addToHistory', false);
  found.slice().reverse().forEach(pos => tr.delete(pos, pos + 1));
  const places = found.map((pos, index) => pos - index);
  tr.setSelection(TextSelection.create(tr.doc, places[0], places[places.length - 1]));
  view.dispatch(tr);
  return editor;
}

/** The markdown with the caret in it as `|`. */
function withCaret(editor) {
  const { state, view } = editor;
  expect(state.selection.empty).toBe(true);
  view.dispatch(state.tr.insertText(CARET));
  return editor.markdown.get().replace(CARET, '|');
}

const typing = editor => open.find(each => each.editor === editor).type;

const transfer = (types, files = []) => {
  const data = { ...types };
  return {
    data,
    files,
    types: Object.keys(data),
    getData: type => data[type] || '',
    setData: (type, value) => { data[type] = value; },
    clearData: () => {},
  };
};

/** Pastes what an app put on the clipboard, as the browser would. */
function paste(editor, types, { shift = false, files } = {}) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  event.clipboardData = transfer(types, files);
  const { input } = editor.view;
  input.shiftKey = shift;
  input.lastKeyCode = shift ? SHIFT : null;
  editor.view.dom.dispatchEvent(event);
  input.shiftKey = false;
  return event;
}

const pasteText = (editor, text, options) => paste(editor, { 'text/plain': text }, options);
const pasteHtml = (editor, html, text = 'x') => paste(editor, { 'text/html': html, 'text/plain': text });

function copy(editor, type = 'copy') {
  const event = new Event(type, { bubbles: true, cancelable: true });
  event.clipboardData = transfer({});
  editor.view.dom.dispatchEvent(event);
  return event.clipboardData.data;
}

function drop(editor, pos, types) {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  event.dataTransfer = transfer(types);
  Object.assign(event, { clientX: 1, clientY: 1 });
  const { view } = editor;
  view.posAtCoords = () => ({ pos, inside: -1 });
  view.dom.dispatchEvent(event);
  delete view.posAtCoords;
  return event;
}

const setSelection = (editor, make) => {
  editor.view.dispatch(editor.state.tr.setSelection(make(editor.state.doc)));
};
const selectAll = editor => setSelection(editor, doc => new AllSelection(doc));

/** Selects from the start of `from` to the end of `to`. */
function selectAcross(editor, from, to) {
  const { from: head } = select(editor, from);
  const { to: end } = select(editor, to);
  setSelection(editor, doc => TextSelection.create(doc, head, end));
}

const LISTS = '- One\n  - Two\n    - Three\n    - Four\n  - Five\n- Six';

describe('copying as text', () => {
  const copied = (markdown, from, to, features) => {
    const editor = start(markdown, features);
    selectAcross(editor, from, to);
    return copy(editor)['text/plain'];
  };

  it.each([
    ['words of a line', 'Some **bold** words', 'Some', 'bold', 'Some **bold**'],
    ['part of a heading', '## A heading here', 'heading', 'heading', 'heading'],
    ['blocks', '# Title\n\nSome *text*', 'Title', 'text', '# Title\n\nSome *text*'],
    ['the end of a block and the start of the next', 'One two\n\nThree four', 'two', 'Three', 'two\n\nThree'],
    ['a quote with the line after it', '> Quoted\n\nAfter', 'Quoted', 'After', '> Quoted\n\nAfter'],
    ['lines in a quote', '> One\n>\n> Two\n>\n> Three', 'One', 'Two', 'One\n\nTwo'],
    ['a line with a break', 'One\ntwo', 'One', 'two', 'One\ntwo'],
    ['words that look like markdown', 'Two \\*stars\\*', 'Two', 'stars*', 'Two \\*stars\\*'],
    ['code in a line, as for a terminal', 'Run `npm test` now', 'npm test', 'npm test', 'npm test'],
    ['a link', 'See [this](https://a.com) now', 'this', 'this', '[this](https://a.com)'],
  ])('%s', (name, markdown, from, to, expected) => {
    expect(copied(markdown, from, to)).toBe(expected);
  });

  it('keeps the spaces around a word', () => {
    const editor = start('One **two** three');
    selectAcross(editor, ' two ', ' two ');
    expect(copy(editor)['text/plain']).toBe(' **two** ');
  });

  it.each([
    ['from the end of a heading', '# One\n\nTwo\n\nEnd', ['One', 1], ['Two', 1], 'Two'],
    ['to the start of a heading', 'One\n\n# Two\n\nEnd', ['One', 0], ['Two', 0], 'One'],
    ['to the start of the next item', '- One\n- Two\n\nEnd', ['One', 0], ['Two', 0], '- One'],
    ['to the start of an item below', '- One\n  - Two\n- Three', ['One', 0], ['Two', 0], '- One'],
    ['from the end of an item', '- One\n- Two\n- Three', ['One', 1], ['Three', 1], '- Two\n- Three'],
    ['from the end of an item with others below', '- One\n  - Two\n- Three', ['One', 1], ['Two', 1], '-\n  - Two'],
  ].filter(each => lists || !/^- /.test(each[1])))('has no empty block at its edge: %s', (name, markdown, from, to, expected) => {
    const editor = start(markdown, [lists].filter(Boolean));
    const place = ([text, atEnd]) => select(editor, text)[atEnd ? 'to' : 'from'];
    const [head, end] = [place(from), place(to)];
    setSelection(editor, doc => TextSelection.create(doc, head, end));
    expect(copy(editor)['text/plain']).toBe(expected);
  });

  it('writes a divider that is selected', () => {
    const editor = start('One\n\n---\n\nTwo');
    setSelection(editor, doc => NodeSelection.create(doc, doc.firstChild.nodeSize));
    expect(copy(editor)['text/plain']).toBe('---');
  });

  it('is the source of the whole document', () => {
    const source = '# One\n\nTwo **three**\n\n> Four';
    const editor = start(source);
    selectAll(editor);
    expect(copy(editor)['text/plain']).toBe(source);
  });

  withFeatures(lists)('of lists', () => {
    it.each([
      ['one item', LISTS, 'Two', 'Two', 'Two'],
      ['items of one list', LISTS, 'Three', 'Four', '- Three\n- Four'],
      ['an item and what is below it', LISTS, 'Two', 'Five', '- Two\n  - Three\n  - Four\n- Five'],
      ['from a deep item out', LISTS, 'Four', 'Six', '- Four\n- Five\n- Six'],
      ['numbers', '1. One\n2. Two\n3. Three', 'Two', 'Three', '1. Two\n2. Three'],
      ['to-dos', '- [x] One\n- [ ] Two', 'One', 'Two', '- [x] One\n- [ ] Two'],
      ['text and the start of a list', 'Before\n\n- One\n- Two', 'Before', 'One', 'Before\n\n- One'],
    ])('%s', (name, markdown, from, to, expected) => {
      expect(copied(markdown, from, to, [lists])).toBe(expected);
    });
  });

  withFeatures(code)('of code', () => {
    it.each([
      ['lines without the fence', '```js\none\n  two\nthree\n```', 'one', 'two', 'one\n  two'],
      ['a block with what is around it', 'Before\n\n```js\none\n```', 'Before', 'one', 'Before\n\n```js\none\n```'],
    ])('%s', (name, markdown, from, to, expected) => {
      expect(copied(markdown, from, to, [code])).toBe(expected);
    });
  });
});

describe('copying as HTML', () => {
  const htmlOf = (editor) => {
    const root = document.createElement('div');
    root.innerHTML = copy(editor)['text/html'];
    root.querySelectorAll('*').forEach((element) => {
      element.removeAttribute('data-pm-slice');
      element.removeAttribute('data-rn-copy');
    });
    return root.innerHTML;
  };

  it('is plain and without classes', () => {
    const editor = start('## Title\n\n> Said\n\nSome **bold** [link](https://a.com)');
    selectAll(editor);
    expect(htmlOf(editor)).toBe('<h2>Title</h2><blockquote><p>Said</p></blockquote>'
      + '<p>Some <strong>bold</strong> <a href="https://a.com">link</a></p>');
  });

  withFeatures(lists, table, code, callout, toggle)('of other blocks', () => {
    it.each([
      ['a list', '- One\n  - Two', '<ul><li>One<ul><li>Two</li></ul></li></ul>'],
      ['a table', '| a | b |\n| --- | ---: |\n| c | d |',
        '<table border="1"><tbody><tr><th>a</th><th align="right">b</th></tr>'
        + '<tr><td>c</td><td align="right">d</td></tr></tbody></table>'],
      ['code', '```js\na < b\n```', '<pre><code class="language-js">a &lt; b</code></pre>'],
      ['a callout', '> [!TIP]\n> Yes', '<blockquote data-callout="tip"><p>Yes</p></blockquote>'],
    ])('%s', (name, markdown, expected) => {
      const editor = start(`${markdown}\n\nEnd`, [lists, table, code, callout, toggle]);
      selectAll(editor);
      expect(htmlOf(editor)).toBe(`${expected}<p>End</p>`);
    });

    it('has the list around lines of one item', () => {
      const editor = start('- One\n\n  Two', [lists]);
      selectAcross(editor, 'One', 'Two');
      expect(htmlOf(editor)).toBe('<ul><li><p>One</p><p>Two</p></li></ul>');
    });

    it('has a box for a to-do and shows what a closed toggle hides', () => {
      const editor = start('- [x] Done\n\n> [!toggle]- More\n> Hidden', [lists, toggle]);
      selectAll(editor);
      const html = htmlOf(editor);
      expect(html).toMatch(/<li[^>]*><input type="checkbox"[^>]*checked[^>]*>\s*Done<\/li>/);
      expect(html).toMatch(/<details open=""[^>]*><summary>More<\/summary><p>Hidden<\/p>/);
    });
  });
});

const EVERYTHING = `# Title

Some **bold**, *it*, ~~old~~, ++under++, ==marked==, \`code\` and [a link](https://a.com/b).
Second line, https://example.com

- One
  - Two
    1. Three
    2. Four

  More of one
- [x] Done
- [ ] To do
  - [ ] Nested

> Quote
>
> > Deeper

> [!WARNING]
> Mind
>
> - this

> [!toggle]- Closed
> Hidden
>
> \`\`\`js
> a < b
> \`\`\`

| a | b |
| --- | :---: |
| **c** | d<br>e |

---

![cat](https://example.com/cat.png)

End`;

describe('from one of our editors to another', () => {
  const shape = editor => JSON.stringify(editor.state.doc.toJSON());

  it('loses nothing of the core', () => {
    const editor = start('# T\n\nA **b** `c` https://example.com\n\n> D\n>\n> E\n\n---\n\nF');
    selectAll(editor);
    const other = start();
    paste(other, copy(editor));
    expect(shape(other)).toBe(shape(editor));
  });

  withFeatures(hasAll)('with every feature', () => {
    it('loses nothing', () => {
      const editor = start(EVERYTHING, everything);
      selectAll(editor);
      const other = start('', everything);
      paste(other, copy(editor));
      expect(other.markdown.get()).toBe(editor.markdown.get());
      expect(shape(other)).toBe(shape(editor));
    });

    it('keeps the new line of a selection that ends below a line', () => {
      const editor = start('One\n\n# Two');
      const [{ from }, { from: to }] = [select(editor, 'One'), select(editor, 'Two')];
      setSelection(editor, doc => TextSelection.create(doc, from, to));
      const other = startAt('ǀThree');
      paste(other, copy(editor));
      expect(withCaret(other)).toBe('One\n\n|Three');
    });

    it('keeps the meaning through a browser that puts styles on it', () => {
      const editor = start(EVERYTHING, everything);
      selectAll(editor);
      const copied = copy(editor);
      const html = copied['text/html'].replace(/<p>/g, '<p style="margin: 0px; color: rgb(0, 0, 0);">');
      const other = start('', everything);
      paste(other, { ...copied, 'text/html': html });
      expect(other.markdown.get()).toBe(EVERYTHING.replace('[!toggle]-', '[!toggle]+'));
    });

    it('loses nothing of the text when the other one has fewer features', () => {
      const editor = start(EVERYTHING, everything);
      selectAll(editor);
      const other = start();
      paste(other, copy(editor));
      const text = other.state.doc.textContent;
      ['Three', 'More of one', 'Done', 'Nested', 'Mind', 'Hidden', 'a < b', 'd', 'End'].forEach((words) => {
        expect(text).toContain(words);
      });
    });
  });
});

describe('cutting', () => {
  it('takes out what it copies, and comes back with undo', () => {
    const editor = start('One\n\nTwo\n\nThree');
    selectAcross(editor, 'Two', 'Three');
    expect(copy(editor, 'cut')['text/plain']).toBe('Two\n\nThree');
    expect(editor.markdown.get().trim()).toBe('One');
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe('One\n\nTwo\n\nThree');
  });
});

describe('telling markdown from other text', () => {
  it.each([
    '# Title', 'Text\n\n## More\n\nText', '- one\n- two', '* one', '+ a\n+ b', '1. one', '3) three\n4) four',
    '- [ ] do', '```\nx\n```', '~~~js\nx', '> quote', '| a | b |\n|---|:-:|\n| c | d |', 'a | b\n--- | ---',
    'see [this](https://a.com)', '![cat](https://a.com/b.png)', 'so **very** good', '**All**', '__this one__ now',
    '~~gone~~', 'run `npm test` now', '# First\n\nimportant things, and more.',
  ])('is markdown: %j', (text) => {
    expect(looksLikeMarkdown(text)).toBe(true);
  });

  it.each([
    'Hello there', 'One\ntwo\n\nthree', '2 * 3 * 4', 'f(*args, **kwargs)', 'a ** b ** c', '#hashtag', 'C# is fine',
    '# install it\nnpm install\n', '#!/bin/sh\necho hi', '2024. A year', '-5 degrees', '--save', 'snake_case_name',
    '__init__.py', 'if __name__ == "__main__":\n    main()', '/**\n * Adds.\n * - one\n */', 'a | b', 'x[1](2)', '[x]', 'a `tick', '12:30 - 13:00 lunch',
    'cost ~~ 5', '***', '', '   ',
  ])('is not: %j', (text) => {
    expect(looksLikeMarkdown(text)).toBe(false);
  });
});

/** `ǀ` is where the caret is, or both ends of the selection. */
describe('pasting text', () => {
  const run = (features, cases) => it.each(cases)('%s', (name, before, text, after) => {
    const editor = startAt(before, features);
    pasteText(editor, text);
    expect(withCaret(editor)).toBe(after);
  });

  run([], [
    ['a word in a line', 'Helloǀ world', ' big', 'Hello big| world'],
    ['bold in a line', 'Hello ǀworld', '**big**', 'Hello **big|**world'],
    ['a word over a word', 'Hello ǀbigǀ world', 'small', 'Hello small| world'],
    ['lines on an empty line', 'ǀ', 'One\nTwo\n\nThree', 'One\nTwo\n\nThree|'],
    ['lines from Windows', 'ǀ', 'One\r\nTwo\r\n\r\nThree\r\n', 'One\nTwo\n\nThree|'],
    ['paragraphs in a line', 'Helǀlo', 'one\n\ntwo', 'Helone\n\ntwo|lo'],
    ['paragraphs before a line', 'ǀHello', 'one\n\ntwo', 'one\n\ntwo|Hello'],
    ['markdown on an empty line', 'ǀ', '# Title\n\nSome **text**', '# Title\n\nSome **text|**'],
    ['markdown between two lines', 'One\n\nǀ\n\nTwo', '# Title\n\nText', 'One\n\n# Title\n\nText|\n\nTwo'],
    ['markdown in a line', 'Helǀlo', '# Title\n\n> Text', 'Hel\n\n# Title\n\n> Text|\n\nlo'],
    ['markdown that was indented', 'ǀ', '    # Title\n\n    Text', '# Title\n\nText|'],
    ['a title in a line', 'Helǀlo', '# Title', 'HelTitle|lo'],
    ['a title on an empty line', 'ǀ', '# Title', '# Title|'],
    ['a title over a whole line', 'ǀHelloǀ', '# Title', '# Title|'],
    ['a word in a title', '## Tiǀtle', 'x', '## Tix|tle'],
    ['a word in an empty title', '## ǀ', 'x', '## x|'],
    ['lines in a title', '## Tiǀtle', 'x\ny', '## Tix\n\ny|tle'],
    ['paragraphs in a quote', '> Heǀ', 'x\n\ny', '> Hex\n>\n> y|'],
    ['over several blocks', 'One ǀtwo\n\n# Thǀree', 'x', 'One x|ree'],
    ['blocks over several blocks', 'ǀOne\n\n# Twoǀ\n\nThree', '> x', '> x|\n\nThree'],
    ['stars that are no markdown', 'ǀ', '2 * 3 * 4 and f(*args)', '2 * 3 * 4 and f(*args)|'],
    ['markdown in code in a line', 'Run `aǀb`', '**x**', 'Run `a**x**|b`'],
    ['an address', 'See ǀ', 'https://example.com', 'See https://example.com|'],
    ['only spaces', 'aǀb', ' ', 'a |b'],
  ]);

  withFeatures(lists)('in lists', () => {
    run([lists], [
      ['a list in an empty item', '- one\n- ǀ\n- two', '- a\n- b', '- one\n- a\n- b|\n- two'],
      ['a list in the only, empty item', '- ǀ', '- a\n- b', '- a\n- b|'],
      ['a list at the end of an item', '- oneǀ\n- two', '- a\n- b', '- one\n- a\n- b|\n- two'],
      ['a list in the middle of an item', '- oǀne', '- a', '- o\n- a|\n- ne'],
      ['a deep list in an inner item', '- one\n  - ǀ', '- a\n  - b\n- c', '- one\n  - a\n    - b\n  - c|'],
      ['bullets among numbers', '1. one\n2. ǀ\n3. two', '- a\n- b', '1. one\n2. a\n3. b|\n4. two'],
      ['bullets among to-dos', '- [x] one\n- [ ] ǀ', '- a\n- b', '- [x] one\n- [ ] a\n- [ ] b|'],
      ['to-dos in an empty to-do', '- [ ] ǀ', '- [x] a\n- [ ] b', '- [x] a\n- [ ] b|'],
      ['a word in an item', '- oǀne', 'x', '- ox|ne'],
      ['paragraphs at the end of an item', '- oneǀ', 'x\n\ny', '- onex\n\n  y|'],
      ['a title and text in an empty item', '- one\n- ǀ\n- two', '# T\n\ntext', '- one\n\n# T\n\ntext|\n\n- two'],
      ['a list in a line', 'Heǀllo', '- a\n- b', 'He\n\n- a\n- b|\n\nllo'],
      ['a list over all of a list', '- ǀone\n- twoǀ', '- a\n- b', '- a\n- b|'],
      ['a list before a line', 'ǀone', '- a', '- a|\n\none'],
      ['a list in an empty item with items below it', '- ǀ\n  - under', '- a\n- b', '- a\n- b|\n- under'],
    ]);
  });

  withFeatures(code)('in code', () => {
    run([code], [
      ['exactly as it is', '```\naǀb\n```', '# x\n\n  **y**\n', '```\na# x\n\n  **y**\n|b\n```'],
    ]);
  });

  withFeatures(table, lists)('in a table', () => {
    const cell = text => `| ${text} | b |\n| --- | --- |\n| c | d |`;
    run([table, lists], [
      ['a word', cell('aǀ'), 'x', cell('ax|')],
      ['formatting', cell('aǀ'), ' **x**', cell('a **x|**')],
      ['lines', cell('ǀ'), 'x\ny\n\nz', cell('x<br>y<br>z|')],
      ['a list', cell('ǀ'), '- x\n- y', cell('- x<br>- y|')],
    ]);

    it('leaves tabs to the table', () => {
      const editor = startAt(cell('aǀ'), [table]);
      pasteText(editor, 'x\ty\nz\tw');
      expect(editor.markdown.get()).toBe('| x | y |\n| --- | --- |\n| z | w |');
    });

    it('takes bold cells for a header only where the header is', () => {
      const cells = '<table><tr><td><b>x</b></td><td>y</td></tr></table>';
      const header = startAt(cell('aǀ'), [table]);
      pasteHtml(header, cells);
      expect(header.markdown.get()).toBe('| x | y |\n| --- | --- |\n| c | d |');
      const body = startAt('| a | b |\n| --- | --- |\n| cǀ | d |', [table]);
      pasteHtml(body, cells);
      expect(body.markdown.get()).toBe('| a | b |\n| --- | --- |\n| **x** | y |');
    });
  });

  withFeatures(toggle)('in the title of a toggle', () => {
    run([toggle], [
      ['a word', '> [!toggle]+ Tiǀtle\n> Body', 'x', '> [!toggle]+ Tix|tle\n> Body'],
      ['paragraphs', '> [!toggle]+ Tiǀ\n> Body', 'x\n\ny', '> [!toggle]+ Tix\n> y|\n>\n> Body'],
    ]);
  });

  it('is undone in one step, apart from what is typed', () => {
    const editor = startAt('Helloǀ world');
    typing(editor)('!');
    pasteText(editor, '# One\n\nTwo');
    typing(editor)('x');
    expect(editor.markdown.get()).toBe('Hello!\n\n# One\n\nTwox world');
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe('Hello!\n\n# One\n\nTwo world');
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe('Hello! world');
  });

  it.each([
    ['nothing but the core', () => []],
    ['every feature', () => everything],
  ])('makes a link of an address, with %s', (name, features) => {
    ['See ǀ', 'ǀ'].forEach((before) => {
      const editor = startAt(before, features());
      const event = pasteText(editor, 'https://example.com/a_b');
      expect(event.defaultPrevented).toBe(true);
      expect(editor.markdown.get()).toBe(before.replace(CARET, 'https://example.com/a_b'));
      const { marks } = editor.state.doc.firstChild.lastChild;
      expect(marks.map(mark => mark.attrs.href)).toEqual(['https://example.com/a_b']);
    });
  });

  it('replaces everything when everything is selected', () => {
    const editor = start('# One\n\nTwo');
    selectAll(editor);
    pasteText(editor, 'x\n\n> y');
    expect(withCaret(editor)).toBe('x\n\n> y|');
  });

  it('replaces a divider that is selected', () => {
    const editor = start('One\n\n---\n\nTwo');
    setSelection(editor, doc => NodeSelection.create(doc, doc.firstChild.nodeSize));
    pasteText(editor, 'x');
    expect(withCaret(editor)).toBe('One\n\nx|\n\nTwo');
  });

  it('is literal with Shift, whatever there is besides it', () => {
    const editor = startAt('**aǀb**\n\nEnd', everything);
    const types = { 'text/plain': '# x\n- **y**', 'text/html': '<h1>x</h1>' };
    expect(paste(editor, types, { shift: true }).defaultPrevented).toBe(true);
    expect(editor.state.doc.firstChild.textContent).toBe('a# x- **y**b');
    expect(editor.state.doc.childCount).toBe(2);
    const { nodeBefore } = editor.state.selection.$from;
    expect(nodeBefore.marks.map(mark => mark.type.name)).toContain('bold');
    // It is text, so it has to come back as text.
    const again = start(editor.markdown.get(), everything);
    expect(again.state.doc.textContent).toBe(editor.state.doc.textContent);
  });

  it('is literal with Shift even for an address over a word', () => {
    const editor = startAt('One ǀtwoǀ', everything);
    pasteText(editor, 'https://example.com', { shift: true });
    expect(editor.markdown.get()).toBe('One https://example.com');
  });
});

describe('with the other features', () => {
  withFeatures(media)('files', () => {
    it('are left alone', () => {
      const editor = start('One');
      const event = paste(editor, {}, { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] });
      expect(event.defaultPrevented).toBe(false);
      expect(editor.markdown.get()).toBe('One');
    });
  });

  withFeatures(toolbar)('an address', () => {
    it('links the selected words', () => {
      const editor = startAt('One ǀtwoǀ', [toolbar]);
      pasteText(editor, 'https://example.com/a');
      expect(editor.markdown.get()).toBe('One [two](https://example.com/a)');
    });
  });

  withFeatures(blocks)('selected blocks', () => {
    it('are copied whole, and what is pasted goes below them', () => {
      const editor = start('One\n\nTwo\n\nThree', [blocks]);
      select(editor, 'One');
      open[open.length - 1].press('Escape');
      expect(editor.state.selection).not.toBeInstanceOf(TextSelection);
      expect(copy(editor)['text/plain']).toBe('One');
      pasteText(editor, '# x');
      expect(editor.markdown.get()).toBe('One\n\n# x\n\nTwo\n\nThree');
    });
  });
});

/** Every `.html` has the markdown it should give beside it. */
describe('pasting from other apps', () => {
  const directory = path.join(__dirname, 'fixtures');
  const read = name => fs.readFileSync(path.join(directory, name), 'utf8');
  const names = fs.readdirSync(directory).filter(name => /\.html$/.test(name))
    .map(name => name.replace('.html', ''));
  const TEXT = {
    'vscode-markdown': '# Title\n\nSome **bold**',
    jetbrains: 'def twice(x):\n    return x * 2',
  };

  withFeatures(hasAll)('with every feature', () => {
    it.each(names)('%s', (name) => {
      const editor = start('', everything);
      pasteHtml(editor, read(`${name}.html`), TEXT[name]);
      expect(`${editor.markdown.get()}\n`).toBe(read(`${name}.md`));
    });
  });

  it.each(names)('%s, with nothing but the core', (name) => {
    const editor = start();
    pasteHtml(editor, read(`${name}.html`), TEXT[name]);
    const { textContent, childCount } = editor.state.doc;
    expect(childCount).toBeGreaterThan(name === 'jetbrains' || name === 'google-sheets' ? 0 : 1);
    editor.state.doc.descendants(node => expect(node.type.name).not.toBe('rawBlock'));
    // All of the words, in whatever is there to hold them.
    const words = read(`${name}.md`).replace(/^```\w*|> \[!\w+\]-?|[^\p{L}\p{N}\n ]|(https?|mailto):\S*/gmu, ' ')
      .split(/\s+/).filter(word => /^\p{L}{4,}$/u.test(word));
    expect(words.filter(word => !textContent.includes(word))).toEqual([]);
  });
});

describe('pasting HTML', () => {
  const run = (features, cases) => it.each(cases)('%s', (name, html, expected) => {
    const editor = start('', features);
    pasteHtml(editor, html);
    expect(editor.markdown.get()).toBe(expected);
  });

  run([], [
    ['marks from styles', '<p><span style="font-weight:600">a</span> <span style="font-style:italic">b</span> '
      + '<span style="text-decoration:line-through">c</span></p>', '**a** *b* ~~c~~'],
    ['not bold where the style says so', '<b style="font-weight:normal">a</b>', 'a'],
    ['a word out of a heading, with the look of the page', '<span style="font-size: 24px; font-weight: 700; '
      + 'display: inline !important; float: none;">Title</span>', 'Title'],
    ['no underline in a link', '<a href="https://a.com"><u>a</u></a>', '[a](https://a.com)'],
    ['links that lead nowhere', '<a href="/x">a</a> <a href="#y">b</a> <a href="javascript:x()">c</a> '
      + '<a href="file:///etc/x">d</a> <a href="data:text/html,x">e</a>', 'a b c d e'],
    ['a bare address', '<p>See <a href="https://example.com/">https://example.com</a></p>', 'See https://example.com'],
    ['two breaks as a new paragraph', 'a<br>b<br><br>c', 'a\nb\n\nc'],
    ['no empty paragraphs', '<p>a</p><p>&nbsp;</p><p><br></p><p>b</p>', 'a\n\nb'],
    ['new lines where the page shows them', '<div style="white-space: pre-wrap">a\nb</div>', 'a\nb'],
    ['no new lines where it does not', '<div>a\nb</div>', 'a b'],
    ['nothing hidden', '<p>a<span style="display:none">b</span><span aria-hidden="true">c</span></p>'
      + '<style>x</style><script>y</script><!-- z --><template>t</template>', 'a'],
    ['a heading with blocks in it', '<h2><div>a</div><div><b>b</b></div></h2>', '## a b'],
    ['a deep heading', '<h6>a</h6>', '###### a'],
    ['a rule', '<p>a</p><hr><p>b</p>', 'a\n\n---\n\nb'],
    ['a picture as a link', '<img src="https://a.com/b.png" alt="cat">', '[cat](https://a.com/b.png)'],
    ['no pixels and no data', 'a<img src="https://a.com/b.gif" width="1" height="1">'
      + '<img src="data:image/png;base64,AAAA" alt="x"><img src="blob:https://a.com/1">', 'a'],
    ['text that looks like markdown in HTML', '<p>2 * 3</p><p># no</p><ul><li>x</li></ul>', '2 * 3\n\n\\# no\n\nx'],
    ['a layout table', '<table role="presentation"><tr><td><p>a</p></td><td><p>b</p></td></tr></table>', 'a\n\nb'],
    ['a quote in a quote', '<blockquote>a<blockquote>b</blockquote></blockquote>', '> a\n>\n> > b'],
  ]);

  withFeatures(lists, table, code, media, callout, toggle)('with every node', () => {
    run([lists, table, code, media, callout, toggle].filter(Boolean), [
      ['an item holding a list of its own only', '<ul><li>a</li><li><ul><li>b</li></ul></li></ul>', '- a\n  - b'],
      ['items starting at five', '<ol start="5"><li>a</li><li>b</li></ol>', '5. a\n6. b'],
      ['to-dos among other items', '<ul><li>a</li><li><input type="checkbox" checked>b</li><li>c</li></ul>',
        '- a\n- [x] b\n- c'],
      ['a heading in an item', '<ul><li><h3>a</h3><p>b</p></li></ul>', '- a\n\n  b'],
      ['code in an item', '<ol><li>a<pre><code>b\nc</code></pre></li></ol>', '1. a\n\n   ```\n   b\n   c\n   ```'],
      ['merged cells', '<table><tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table>',
        '| a | b |\n| --- | --- |\n|  | c |'],
      ['a table in a table cell', '<table><tr><td>a</td><td><table><tr><td>b</td><td>c</td></tr></table></td></tr></table>',
        '| a | b c |\n| --- | --- |'],
      ['code with its language', '<pre class="language-css"><code>a {\n  b: c;\n}</code></pre>',
        '```css\na {\n  b: c;\n}\n```'],
      ['code with a line for every element', '<pre><code><div>a</div><div>b</div></code></pre>', '```\na\nb\n```'],
      ['a picture', '<p>a <img src="https://a.com/b.png" alt="cat"> b</p>', 'a ![cat](https://a.com/b.png) b'],
      ['an empty list', '<ul><li></li><li> </li></ul><p>a</p>', 'a'],
    ]);
  });

  it('joins a word with the space beside it', () => {
    const editor = startAt('Oneǀtwo');
    pasteHtml(editor, '<span>&nbsp;and</span><span> </span>', ' and ');
    expect(withCaret(editor)).toBe('One and |two');
  });

  it('reads the markdown somebody wrote over HTML that is only its lines', () => {
    const editor = start();
    pasteHtml(editor, '<p># One</p><p>Two **three**</p>', '# One\n\nTwo **three**');
    expect(editor.markdown.get()).toBe('# One\n\nTwo **three**');
  });

  withFeatures(lists)('from the read-only view, where a browser leaves out the boxes', () => {
    run([lists], [
      ['to-dos', '<ul class="rn-md-todos"><li class="rn-md-todo"><div class="rn-md-todo__body">'
        + '<p style="color: gray; text-decoration: line-through;">a</p></div></li>'
        + '<li class="rn-md-todo"><div class="rn-md-todo__body"><p>b</p></div></li></ul>', '- [x] a\n- [ ] b'],
    ]);
  });

  withFeatures(hasAll)('from the read-only view', () => {
    it('is what it was written as', () => {
      const editor = start('', everything);
      pasteHtml(editor, renderView(EVERYTHING, NAMES.map(optionalView).filter(Boolean)));
      expect(editor.markdown.get()).toBe(EVERYTHING);
    });
  });

  it('is not fooled by the marks of another ProseMirror editor', () => {
    const editor = start();
    pasteHtml(editor, '<p data-pm-slice="3 3 [&quot;tableCell&quot;,null]">One</p><p>Two</p>');
    expect(editor.markdown.get()).toBe('One\n\nTwo');
  });
});

describe('dropping', () => {
  it('puts text from outside where it was dropped', () => {
    const editor = startAt('Hello ǀworld\n\nEnd');
    const event = drop(editor, 7, { 'text/plain': 'big **bad** ' });
    expect(event.defaultPrevented).toBe(true);
    expect(editor.markdown.get()).toBe('Hello big **bad** world\n\nEnd');
    undo(editor.state, editor.view.dispatch);
    expect(editor.markdown.get()).toBe('Hello world\n\nEnd');
  });

  it('puts blocks between blocks', () => {
    const editor = start('One\n\nTwo');
    drop(editor, 5, { 'text/plain': 'x', 'text/html': '<h2>x</h2>' });
    expect(withCaret(editor)).toBe('One\n\n## x|\n\nTwo');
  });

  it('leaves what is dragged inside the editor to ProseMirror', () => {
    const editor = start('One two\n\nThree');
    const { view } = editor;
    select(editor, 'two');
    view.dragging = { slice: view.state.selection.content(), move: true };
    drop(editor, 13, {});
    expect(editor.markdown.get()).toBe('One\n\nThrtwoee');
  });
});

it('reads 100 KB of markdown in a moment', () => {
  // How long the page takes to show it is measured in clipboard.spec.js.
  const part = '## Title\n\nSome **bold** text with [a link](https://a.com) in it.\n\n> A quote\n\n';
  const editor = start('Before\n\nAfter');
  const before = Date.now();
  const content = readText(editor, part.repeat(Math.ceil(100000 / part.length)), []);
  editor.state.apply(insertSlice(editor.state.tr, toSlice(editor, content)));
  // Under a second on its own; the room is for a machine that runs every package's tests at once.
  expect(Date.now() - before).toBeLessThan(10000);
  expect(content.childCount).toBeGreaterThan(3000);
});
