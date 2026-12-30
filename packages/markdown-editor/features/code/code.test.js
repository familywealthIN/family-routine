import { openEditor, readsAs, renderView, rewrite, select } from '../../testing';
import code from './index';
import view from './view';
import { findLanguage, joinInfo, languages, languageTitle, splitInfo } from './languages';
import { highlight } from './highlighter';
import { loadHighlighter } from './loadHighlighter';

const features = [code];
let open = null;

/** An editor on `markdown`, closed again after the test. */
function edit(markdown, more = []) {
  open = openEditor(markdown, [...features, ...more]);
  return {
    ...open,
    markdown: () => open.editor.markdown.get(),
    block: (index = 0) => open.editor.state.doc.child(index),
    /** Mod-Alt and a digit: 8 for code, 0 for text. */
    convert: digit => open.press(digit, { code: `Digit${digit}`, ctrlKey: true, altKey: true }),
    /** The text of the block with the cursor in it, as `|`. */
    cursor: () => {
      const { $from, $to } = open.editor.state.selection;
      const text = $from.parent.textContent;
      return $from.pos === $to.pos
        ? `${text.slice(0, $from.parentOffset)}|${text.slice($from.parentOffset)}`
        : `${text.slice(0, $from.parentOffset)}[${text.slice($from.parentOffset, $to.parentOffset)}]${text.slice($to.parentOffset)}`;
    },
    selectAll: () => open.editor.commands.setTextSelection({
      from: 0, to: open.editor.state.doc.content.size,
    }),
  };
}

afterEach(() => {
  if (open) open.destroy();
  open = null;
});

const fenced = (text, info = '') => `\`\`\`${info}\n${text}\n\`\`\``;

describe('markdown', () => {
  it.each([
    ['a language', fenced('const a = 1;', 'js')],
    ['none', fenced('plain')],
    ['more after the language', fenced('a', 'js title="My file" {1,3}')],
    ['more touching the language', fenced('a', 'js{1,3}')],
    ['a file name', fenced('a', 'js:src/app.js')],
    ['only braces', fenced('a', '{1,3}')],
    ['an unknown language', fenced('a', 'befunge-93')],
    ['odd characters', fenced('a', 'c++<b>&"x"')],
    ['a backslash', fenced('a', 'a\\_b')],
    ['an empty block', '```js\n```'],
    ['empty lines at the end', fenced('a\n\n')],
    ['empty lines at the start', fenced('\n\na')],
    ['spaces kept', fenced('  a\n\tb  \n   ')],
    ['backticks inside', '````\n```js\na\n```\n````'],
    ['a longer run inside', '``````\n`````\n``````'],
    ['markdown inside', fenced('# a\n- b\n> **c** <d> &amp; \\e')],
    ['a backtick after a tilde fence', '~~~js `x`\na\n~~~'],
    ['a tilde fence and tildes inside', '~~~~js `x`\n~~~\na\n~~~~'],
    ['in a quote', '> ```js\n> a\n>\n>   b\n>\n> ```'],
    ['two in a row', `${fenced('a')}\n\n${fenced('b')}`],
  ])('is written as it was read: %s', (name, markdown) => {
    expect(rewrite(markdown, features)).toBe(markdown);
  });

  it.each([
    ['tildes', '~~~js\na\n~~~', fenced('a', 'js')],
    ['a fence longer than it has to be', '`````js\na\n`````', fenced('a', 'js')],
    ['indented code', '    a\n\n      b', fenced('a\n\n  b')],
    ['a single empty line', '```\n\n```', '```\n```'],
    ['spaces around the info', '```  js   x  \na\n```', fenced('a', 'js   x')],
  ])('is only tidied when it is edited: %s', (name, markdown, tidy) => {
    const { editor } = edit(`${markdown}\n\nend`);
    select(editor, 'end', { cursor: true });
    editor.commands.insertContent('!');
    expect(editor.markdown.get()).toBe(`${markdown}\n\nend!`);
    expect(rewrite(markdown, features)).toBe(tidy);
  });

  it('reads the language and keeps the rest apart', () => {
    const { block } = edit(fenced('a', 'js title="x"'));
    expect(block().attrs).toEqual({ language: 'js', meta: ' title="x"' });
    expect(readsAs(fenced('a\nb', 'js'), features)).toBe('doc(codeBlock("a\\nb"))');
  });

  it('does not take what follows a missing language for one', () => {
    expect(joinInfo({ language: '', meta: ' title="x"' })).toBe('text title="x"');
    expect(joinInfo({ language: '', meta: '{1}' })).toBe('{1}');
    expect(splitInfo('{1}')).toEqual({ language: '', meta: '{1}' });
  });

  it('writes a block added below a fence nobody closed outside of it', () => {
    const {
      editor, press, type, markdown,
    } = edit('one\n\n```js\na\n');
    editor.commands.focus('end');
    press('Enter', { ctrlKey: true });
    expect(markdown()).toBe('one\n\n```js\na\n');
    type('after');
    expect(markdown()).toBe(`one\n\n${fenced('a', 'js')}\n\nafter`);
  });

  it('leaves a fence nobody closed alone otherwise', () => {
    const { editor, markdown } = edit('first\n\n```js\na\n');
    select(editor, 'first', { cursor: true });
    editor.commands.insertContent('!');
    expect(markdown()).toBe('first!\n\n```js\na\n');
  });
});

describe('inside a list', () => {
  const { Node } = jest.requireActual('@tiptap/core');
  /** A stand-in: features do not lean on each other, not even to be tested. */
  const lists = {
    name: 'lists',
    extensions: () => [
      Node.create({ name: 'bulletList', group: 'block', content: 'listItem+', renderHTML: () => ['ul', 0] }),
      Node.create({ name: 'listItem', content: 'paragraph block*', defining: true, renderHTML: () => ['li', 0] }),
    ],
    tokens: { bullet_list: { block: 'bulletList' }, list_item: { block: 'listItem' } },
    nodes: {
      bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
      listItem: (state, node) => state.renderContent(node),
    },
  };
  const LIST = '- one\n\n  ```js\n  a\n\n    b\n  ```\n- two';

  it('keeps code where it is', () => {
    expect(rewrite(LIST, [...features, lists])).toBe(LIST);
  });

  it('turns it to text there', () => {
    const { editor, press } = edit(LIST, [lists]);
    const { from } = select(editor, 'a\n');
    editor.commands.setTextSelection(from);
    press('Backspace');
    expect(editor.state.doc.child(0).child(0).toString())
      .toBe('listItem(paragraph("one"), paragraph("a", hardBreak, hardBreak, "  b"))');
  });

  it('takes the line that becomes code out of it', () => {
    const { editor, type, markdown } = edit('- one\n- two\n- three', [lists]);
    const { from } = select(editor, 'two');
    editor.commands.setTextSelection(from);
    type('```js ');
    expect(markdown()).toBe('- one\n\n```js\ntwo\n```\n\n- three');
  });
});

describe('the view', () => {
  it('prints code and its language as text', () => {
    const html = renderView(fenced('<script>alert(1)</script> &amp;', '"><img/src=x>'), [view]);
    const root = document.createElement('div');
    root.innerHTML = html;
    expect(root.querySelector('script, img')).toBe(null);
    expect(root.querySelector('code').textContent).toBe('<script>alert(1)</script> &amp;\n');
    expect(root.querySelector('.rn-code__language').textContent).toBe('"><img/src=x>');
  });

  it('names known languages, and shows indented code the same way', () => {
    expect(renderView(fenced('a', 'ts'), [view])).toContain('>TypeScript<');
    expect(renderView('    a', [view])).toContain('>Plain text<');
  });

  /** The view of `markdown`, mounted. */
  function mount(markdown) {
    const root = document.createElement('div');
    root.innerHTML = renderView(markdown, [view]);
    document.body.appendChild(root);
    const cleanup = view.mount(root, {});
    return { root, code: root.querySelector('code'), cleanup };
  }

  it('colours without changing the text', async () => {
    const source = 'const a = "<b>&amp;</b>"; // `x` \n\n\ttail';
    const mounted = mount(fenced(source, 'js'));
    await loadHighlighter();
    expect(mounted.code.querySelector('.hljs-keyword').textContent).toBe('const');
    expect(mounted.code.textContent).toBe(`${source}\n`);
    expect(mounted.code.querySelector('b')).toBe(null);
    mounted.cleanup();
  });

  it('leaves a language it does not know plain', async () => {
    const { code: element } = mount(`${fenced('const a', 'befunge')}\n\n${fenced('const a', 'constructor')}`);
    await loadHighlighter();
    expect(element.children.length).toBe(0);
  });

  it('gives its button back', () => {
    const { root, cleanup } = mount(fenced('a'));
    expect(root.querySelectorAll('button').length).toBe(1);
    cleanup();
    expect(root.querySelectorAll('button').length).toBe(0);
  });
});

describe('the highlighter', () => {
  it('knows every language in the menu', () => {
    languages.forEach(({ id, aliases }) => {
      expect(findLanguage(id).id).toBe(id);
      aliases.forEach(alias => expect(findLanguage(alias).id).toBe(id));
      expect(() => highlight('a <b c="d"> // 1', id)).not.toThrow();
    });
    expect(highlight('<b class="x">&lt;</b>', 'html').length).toBeGreaterThan(3);
  });

  it('returns runs that cover the text they colour', () => {
    const text = 'let s = `a ${b} \'c\' &quot;`;';
    const runs = highlight(text, 'js');
    const strings = runs.filter(({ className }) => className === 'hljs-string');
    expect(strings.map(({ from, to }) => text.slice(from, to))).toEqual(['`a ', ' \'c\' &quot;`']);
    runs.reduce((end, { from, to }) => {
      expect(from).toBeGreaterThanOrEqual(end);
      expect(to).toBeGreaterThan(from);
      return to;
    }, 0);
  });

  it('leaves very long code plain', () => {
    expect(highlight('let a;\n'.repeat(4000), 'js')).toEqual([]);
  });

  it('names languages', () => {
    expect(languageTitle('JS')).toBe('JavaScript');
    expect(languageTitle('')).toBe('Plain text');
    expect(languageTitle('c\\+\\+')).toBe('C++');
    expect(languageTitle('befunge')).toBe('befunge');
  });
});

describe('typing', () => {
  it.each([
    ['```', ' ', ''], ['```js', ' ', 'js'], ['~~~', ' ', ''], ['```c++', ' ', 'c++'],
  ])('%s and a space makes a block', (typed, end, language) => {
    const { type, block } = edit('');
    type(typed + end);
    expect(block().type.name).toBe('codeBlock');
    expect(block().attrs.language).toBe(language);
    expect(block().textContent).toBe('');
  });

  it('makes one on Enter as well, and leaves other text alone', () => {
    const { type, press, block, markdown } = edit('');
    type('```python');
    press('Enter');
    type('a = 1');
    expect(block().attrs.language).toBe('python');
    expect(markdown()).toBe(fenced('a = 1', 'python'));
  });

  it('does nothing in the middle of a line or in code', () => {
    const { type, block } = edit('');
    type('a ``` b');
    expect(block().type.name).toBe('paragraph');
    const other = edit(fenced('', ''));
    other.editor.commands.focus('start');
    other.type('``` ');
    expect(other.block().textContent).toBe('``` ');
  });

  it('keeps what stood after the cursor', () => {
    const { editor, type, markdown } = edit('rest');
    editor.commands.focus('start');
    type('```js ');
    expect(markdown()).toBe(fenced('rest', 'js'));
  });
});

describe('keys', () => {
  it('indents at the cursor', () => {
    const { editor, press, cursor } = edit(fenced('ab'));
    editor.commands.setTextSelection(2);
    press('Tab');
    expect(cursor()).toBe('a  |b');
  });

  it('indents the lines that are selected, but no empty ones', () => {
    const { editor, press, block } = edit(fenced('a\n\nb\nc'));
    // Up to the start of `c`, which is not to say `c`.
    editor.commands.setTextSelection({ from: 1, to: 6 });
    press('Tab');
    expect(block().textContent).toBe('  a\n\n  b\nc');
  });

  it('indents and outdents over and over with the same selection', () => {
    const { editor, press, cursor } = edit(fenced('one\ntwo\nthree'));
    editor.commands.setTextSelection({ from: 1, to: 8 });
    expect(cursor()).toBe('[one\ntwo]\nthree');
    press('Tab');
    press('Tab');
    expect(cursor()).toBe('[    one\n    two]\nthree');
    press('Tab', { shiftKey: true });
    expect(cursor()).toBe('[  one\n  two]\nthree');
    press('Tab', { shiftKey: true });
    press('Tab', { shiftKey: true });
    expect(cursor()).toBe('[one\ntwo]\nthree');
  });

  it('outdents the line of the cursor, tabs too', () => {
    const { editor, press, cursor } = edit(fenced('\tone\n   two'));
    select(editor, 'one', { cursor: true });
    press('Tab', { shiftKey: true });
    expect(cursor()).toBe('one|\n   two');
    select(editor, 'two', { cursor: true });
    press('Tab', { shiftKey: true });
    expect(cursor()).toBe('one\n two|');
  });

  it.each([['Enter', {}], ['Enter', { shiftKey: true }]])('goes on as far in: %s %j', (key, modifiers) => {
    const { editor, press, cursor } = edit(fenced('if a:\n    b', 'python'));
    editor.commands.setTextSelection(12);
    press(key, modifiers);
    expect(cursor()).toBe('if a:\n    b\n    |');
    expect(editor.state.doc.childCount).toBe(2);
  });

  it('does not indent past the cursor', () => {
    const { editor, press, cursor } = edit(fenced('    a'));
    editor.commands.setTextSelection(3);
    press('Enter');
    expect(cursor()).toBe('  \n  |  a');
  });

  it('leaves on the third Enter, without the empty lines', () => {
    const { editor, press, cursor, markdown } = edit(`${fenced('  a')}\n\nend`);
    editor.commands.setTextSelection(4);
    press('Enter');
    press('Enter');
    expect(cursor()).toBe('  a\n  \n  |');
    press('Enter');
    expect(cursor()).toBe('|');
    expect(markdown()).toBe(`${fenced('  a')}\n\n\n\nend`);
    editor.commands.undo();
    expect(editor.state.doc.childCount).toBe(2);
  });

  it('leaves code that ends the note without adding to it', () => {
    const { editor, press, type, markdown } = edit(fenced('a'));
    editor.commands.setTextSelection(2);
    press('Enter');
    press('Enter');
    press('Enter');
    type('b');
    expect(markdown()).toBe(`${fenced('a')}\n\nb`);
  });

  it('stays for empty lines in the middle', () => {
    const { editor, press, cursor } = edit(fenced('a\nb'));
    editor.commands.setTextSelection(2);
    press('Enter');
    press('Enter');
    press('Enter');
    expect(cursor()).toBe('a\n\n\n|\nb');
  });

  it('leaves from anywhere with Mod-Enter', () => {
    const { editor, press, cursor, block } = edit(`${fenced('a\nb')}\n\nend`);
    editor.commands.setTextSelection(2);
    press('Enter', { ctrlKey: true });
    expect(cursor()).toBe('|');
    expect(block(0).textContent).toBe('a\nb');
    expect(block(2).textContent).toBe('end');
  });

  it('turns to text on Backspace at the start, each line its own', () => {
    const { editor, press, markdown, block } = edit(fenced('a *b*\n\nc', 'js'));
    editor.commands.setTextSelection(1);
    press('Backspace');
    expect(block().type.name).toBe('paragraph');
    expect(block().textBetween(0, block().content.size, '', '|')).toBe('a *b*||c');
    expect(readsAs(markdown(), features)).toBe('doc(paragraph("a *b*", hardBreak, hardBreak, "c"))');
    editor.commands.undo();
    expect(markdown()).toBe(fenced('a *b*\n\nc', 'js'));
  });

  it('turns an empty block to text, also one just made', () => {
    const {
      type, press, block, cursor, markdown,
    } = edit('');
    type('```js ');
    press('Backspace');
    expect(block().type.name).toBe('paragraph');
    expect(cursor()).toBe('|');
    expect(markdown()).toBe('');
  });

  it('selects the code first and then the rest', () => {
    const { editor, press, cursor } = edit(`one\n\n${fenced('a\nb')}`);
    select(editor, 'a', { cursor: true });
    press('a', { ctrlKey: true });
    expect(cursor()).toBe('[a\nb]');
    press('a', { ctrlKey: true });
    expect(editor.state.selection.from).toBe(0);
  });

  it('gets above code that opens the note, and below code that ends it', () => {
    const { editor, press, cursor, block } = edit(fenced('a'));
    editor.commands.setTextSelection(1);
    press('ArrowUp');
    expect(cursor()).toBe('|');
    expect(block(1).type.name).toBe('codeBlock');
    press('ArrowUp');
    expect(editor.state.doc.childCount).toBe(3);
  });
});

describe('pasting', () => {
  function paste({ editor }, data) {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    event.clipboardData = {
      getData: type => data[type] || '', types: Object.keys(data), files: [], items: [],
    };
    editor.view.dom.dispatchEvent(event);
  }

  it('puts plain text in code as it is', () => {
    const opened = edit(fenced('ab'));
    opened.editor.commands.setTextSelection(2);
    paste(opened, { 'text/plain': '# x\r\n\r\n- **y**', 'text/html': '<h1>x</h1><ul><li>y</li></ul>' });
    expect(opened.cursor()).toBe('a# x\n\n- **y**|b');
    expect(opened.editor.state.doc.child(0).textContent).toBe('a# x\n\n- **y**b');
  });

  it('takes the text of HTML that comes without any', () => {
    const opened = edit(fenced('ab'));
    opened.editor.commands.setTextSelection(2);
    paste(opened, { 'text/html': '<p>x <b>y</b></p><p>z</p>' });
    expect(opened.block().textContent).toBe('ax y\nzb');
  });

  it('makes a block of lines copied in VS Code', () => {
    const opened = edit('');
    paste(opened, { 'text/plain': 'a = 1\nb = 2\n', 'vscode-editor-data': '{"mode":"python"}' });
    expect(opened.markdown()).toBe(fenced('a = 1\nb = 2', 'python'));
  });

  it('leaves HTML that comes without text to whoever reads HTML', () => {
    const opened = edit('');
    paste(opened, { 'text/html': '<p>one</p><p>two</p>' });
    expect(opened.markdown()).toBe('one\n\ntwo');
  });

  it.each([
    ['one word', 'word', '{"mode":"python"}'],
    ['a note', 'one\n\ntwo', '{"mode":"markdown"}'],
    ['broken data', 'one\n\ntwo', '{'],
  ])('does not make one of %s', (name, text, data) => {
    const opened = edit('');
    paste(opened, { 'text/plain': text, 'vscode-editor-data': data });
    expect(opened.editor.state.doc.toString()).not.toContain('codeBlock');
  });
});

describe('turning blocks into code and back', () => {
  it('makes selected paragraphs the lines of one block', () => {
    const { selectAll, convert, markdown, editor } = edit('one **b**\ntwo\n\nthree\n\n\n\nfour');
    selectAll();
    convert('8');
    expect(markdown()).toBe(fenced('one b\ntwo\nthree\n\nfour'));
    editor.commands.undo();
    expect(markdown()).toBe('one **b**\ntwo\n\nthree\n\n\n\nfour');
  });

  it('leaves out the empty paragraph that ends every note', () => {
    const { editor, convert, markdown } = edit('one\n\ntwo');
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' });
    editor.commands.selectAll();
    convert('8');
    expect(markdown()).toBe(fenced('one\ntwo'));
    expect(editor.state.doc.lastChild.type.name).toBe('paragraph');
  });

  it('keeps what lies between apart', () => {
    const { selectAll, convert, markdown } = edit('one\n\n---\n\n## two\n\nthree');
    selectAll();
    convert('8');
    expect(markdown()).toBe(`${fenced('one')}\n\n---\n\n${fenced('two\nthree')}`);
  });

  it('keeps the cursor where it was', () => {
    const { editor, convert, cursor } = edit('one\ntwo');
    select(editor, 'tw', { cursor: true });
    convert('8');
    expect(cursor()).toBe('one\ntw|o');
  });

  it('goes back with the same key, every line its own', () => {
    const { editor, convert, markdown } = edit(`${fenced('one\n\n  two')}\n\nend`);
    editor.commands.setTextSelection(2);
    convert('8');
    expect(editor.state.doc.child(0).type.name).toBe('paragraph');
    expect(editor.state.doc.child(0).textBetween(0, 10, '', '|')).toBe('one||  two');
    expect(readsAs(markdown(), features)).toBe('doc(paragraph("one", hardBreak, hardBreak, "two"), paragraph("end"))');
  });

  it('does not run lines together in a heading', () => {
    const { editor, press, markdown } = edit(fenced('one\ntwo'));
    editor.commands.setTextSelection(2);
    press('2', { code: 'Digit2', ctrlKey: true, altKey: true });
    expect(markdown()).toBe('## one two');
  });

  it('shows what is not text as markdown', () => {
    const { Node } = jest.requireActual('@tiptap/core');
    const image = Node.create({
      name: 'pic', group: 'inline', inline: true, atom: true, renderHTML: () => ['img'],
    });
    const pictures = {
      name: 'pictures',
      extensions: () => [image],
      tokens: { image: { node: 'pic' } },
      nodes: { pic: state => state.text('![](x.png)', false) },
    };
    const { selectAll, convert, markdown } = edit('a ![](x.png) b\n\nc', [pictures]);
    selectAll();
    convert('8');
    expect(markdown()).toBe(fenced('a ![](x.png) b\nc'));
  });
});

describe('colours in the editor', () => {
  const coloured = ({ editor }) => Array.from(editor.view.dom.querySelectorAll('[class^="hljs-"]'))
    .map(span => span.textContent);

  it('follow the text', async () => {
    const opened = edit(`${fenced('let a', 'js')}\n\n${fenced('let b', 'befunge')}`);
    await loadHighlighter();
    expect(coloured(opened)).toEqual(['let']);
    opened.editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'up' }] });
    expect(coloured(opened)).toEqual(['let']);
    select(opened.editor, 'let a', { cursor: true });
    opened.type(' = 1');
    expect(coloured(opened)).toEqual(['let', '1']);
    opened.editor.commands.undo();
    expect(coloured(opened)).toEqual(['let']);
  });

  it('come with a copy of a block, a new value and another language', async () => {
    const opened = edit(fenced('let a', 'js'));
    await loadHighlighter();
    const { editor } = opened;
    editor.view.dispatch(editor.state.tr.insert(0, editor.state.doc.child(0)));
    expect(coloured(opened)).toEqual(['let', 'let']);
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'language', 'befunge'));
    expect(coloured(opened)).toEqual(['let']);
    editor.markdown.set(fenced('def f', 'python'));
    expect(coloured(opened)).toEqual(['def', 'f']);
  });

  it('wait for an input method to finish', async () => {
    const opened = edit(fenced('x', 'js'));
    await loadHighlighter();
    const { view: { state }, view: editorView } = opened.editor;
    editorView.dispatch(state.tr.insertText('let ', 1).setMeta('composition', 1));
    expect(coloured(opened)).toEqual([]);
    editorView.dom.dispatchEvent(new Event('compositionend'));
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(coloured(opened)).toEqual(['let']);
  });
});
