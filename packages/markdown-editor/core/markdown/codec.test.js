/* eslint-env jest */
import { openEditor, readsAs, renderView, rewrite, select } from '../../testing';
import { composeDialect } from '../registry';
import { createViewDialect } from './dialect';
import { markedQuotes } from './markedQuotes';

const DOCUMENTS = {
  paragraphs: 'One\n\nTwo\n\nThree',
  'line breaks': 'one\ntwo\nthree',
  headings: '# One\n\n## Two\n\n### Three\n\ntext',
  marks: 'a **bold** b *italic* c ~~gone~~ d ++under++ e ==mark== f `code` g',
  nested: '**bold *and italic* text** then ***both***',
  'sub and sup': 'H~2~O and x^2^',
  links: '[text](https://example.com/a_b) and [with title](https://example.com "A title")',
  'bold in a link': '[some **bold** text](https://example.com)',
  'bare link': 'See https://example.com/a_b*c for more',
  'bare link in bold': '**https://example.com/a** b',
  'bare link before a delimiter it could take in': '~~see <https://example.com/a>~~ b',
  quote: '> one\n> two\n>\n> three',
  'nested quote': '> outer\n>\n> > inner',
  rule: 'above\n\n---\n\nbelow',
  'empty paragraph': 'above\n\n\n\nbelow',
  'two empty paragraphs': 'above\n\n\n\n\n\nbelow',
  'code with backticks': 'type ``a ` b`` here',
};

describe('markdown round trip', () => {
  Object.keys(DOCUMENTS).forEach((name) => {
    it(`writes ${name} the way it reads it`, () => {
      expect(rewrite(DOCUMENTS[name])).toBe(DOCUMENTS[name]);
    });
  });

  it.each([
    'Setext\n======\n\ntext',
    '* * *',
    '__bold__ and _italic_',
    'trailing spaces  \nbreak',
    'hard\\\nbreak',
    '#### four\n##### five',
    '> lazy\nquote',
    '    indented code',
    '<div>html</div>',
    '&amp; &copy; :smile:',
    'a\n\n\n\n\nb\n',
    '[ref]\n\n[ref]: https://example.com',
    'foot[^1]\n\n[^1]: note',
  ])('leaves %j alone until it is edited', (source) => {
    const { editor, destroy } = openEditor(source);
    expect(editor.markdown.get()).toBe(source);
    destroy();
  });

  it('changes only the block that was edited', () => {
    const source = 'Title\n=====\n\n__one__  \ntwo\n\n* * *\n\nlast';
    const { editor, changes, destroy } = openEditor(source);
    select(editor, 'last', { cursor: true });
    editor.commands.insertContent('!');
    expect(changes[changes.length - 1]).toBe(source.replace('last', 'last!'));
    destroy();
  });

  it('says nothing on open, or when the host echoes the value back', () => {
    const { editor, changes, destroy } = openEditor('* odd\n__style__');
    editor.commands.focus('end');
    expect(changes).toEqual([]);
    editor.commands.insertContent('!');
    expect(changes).toHaveLength(1);
    const { doc } = editor.state;
    editor.markdown.set(changes[0]);
    expect(editor.state.doc).toBe(doc);
    destroy();
  });
});

describe('text that looks like markdown', () => {
  const typed = (text) => {
    const { editor, destroy } = openEditor('');
    editor.view.dispatch(editor.state.tr.insertText(text));
    const markdown = editor.markdown.get();
    destroy();
    return markdown;
  };

  it.each([
    ['2 * 3 * 4', '2 * 3 * 4'],
    ['snake_case_name', 'snake_case_name'],
    ['a < b & c', 'a < b & c'],
    ['#hashtag', '#hashtag'],
    ['costs ~5', 'costs ~5'],
  ])('is not escaped when it needs no escaping: %s', (text, markdown) => {
    expect(typed(text)).toBe(markdown);
  });

  it.each([
    '# not a heading', '> not a quote', '- not a list', '1. not a list', '1) nor this',
    '*not italic*', '**not bold**', '~~not struck~~', '==not marked==', '++not under++',
    '`not code`', '[not](a link)', '![not](an image)', '---', '***', '===', '| a | b |',
    'x^2^', 'H~2~O', '&amp;', ':smile:', '\\*', '```', '~~~', '<b>', 'a\\', '    indented',
    '+ plus', '[x] box', '<https://example.com>', '_a_', '* * *', ': colon', '[^1]: note',
  ])('comes back as the same text: %s', (text) => {
    const markdown = typed(text);
    const { editor, destroy } = openEditor(markdown);
    expect(editor.state.doc.toString()).toMatch(/^doc\(paragraph\(/);
    expect(editor.state.doc.textContent).toBe(text.trim());
    destroy();
  });
});

describe('marks in awkward places', () => {
  const marked = (text, target, mark) => {
    const { editor, destroy } = openEditor(text);
    select(editor, target);
    editor.commands.setMark(mark);
    const markdown = editor.markdown.get();
    const wanted = JSON.stringify(editor.state.doc.toJSON());
    destroy();
    const again = openEditor(markdown);
    const read = JSON.stringify(again.editor.state.doc.toJSON());
    again.destroy();
    return { markdown, wanted, read };
  };

  it.each([
    ['say "hi"there', '"hi"', 'bold'],
    ['foo(bar)baz', '(bar)', 'italic'],
    ['word', 'or', 'bold'],
    ['a-b-c', '-b-', 'strike'],
    ['x!y', '!', 'bold'],
  ])('%s with %s marked reads back the same', (text, target, mark) => {
    const { read, wanted } = marked(text, target, mark);
    expect(read).toBe(wanted);
  });

  it('leaves spaces outside the marks', () => {
    expect(marked('one two three', ' two ', 'bold').markdown).toBe('one **two** three');
  });
});

describe('what the editor has no block for', () => {
  it('is kept as its source', () => {
    expect(readsAs('| a |\n|---|\n| b |')).toBe('doc(rawBlock("| a |\\n|---|\\n| b |"))');
    expect(readsAs('[x]: https://example.com')).toContain('rawBlock');
  });

  it('is written back unchanged', () => {
    const table = '| a |\n|---|\n| b |';
    expect(rewrite(`before\n\n${table}\n\nafter`)).toBe(`before\n\n${table}\n\nafter`);
  });
});

describe('the read-only view', () => {
  it('never lets text inject markup', () => {
    const html = renderView('<img src=x onerror=alert(1)> [x](javascript:alert(1))');
    expect(html).not.toMatch(/<img|href="javascript/);
  });

  it('shows line breaks and blank paragraphs as the editor does', () => {
    expect(renderView('a\nb')).toContain('<br>');
    expect(renderView('a\n\n\n\nb')).toContain('rn-md-blank');
    // The `>` of an empty quote is not a blank line below it.
    expect(renderView('> a\n>\n> >\n>\n> b')).not.toContain('rn-md-blank');
  });

  it('still renders footnotes, definitions and abbreviations', () => {
    expect(renderView('a[^1]\n\n[^1]: note')).toContain('footnote');
    expect(renderView('Term\n: Definition')).toContain('<dl>');
    expect(renderView('HTML\n\n*[HTML]: Hyper')).toContain('<abbr');
  });
});

describe('quotes that are named on their first line', () => {
  const quote = {
    name: 'named',
    markdownIt: md => markedQuotes(md, {
      name: 'named',
      read: (line) => {
        const [found, title] = /^\[!named\](.*)$/.exec(line) || [];
        return found ? { meta: { found: true }, title: title && title.trim() } : null;
      },
    }),
  };
  const parse = markdown => createViewDialect(composeDialect([quote])).parse(markdown, {});
  const tokens = markdown => parse(markdown)
    .map(({ type, content }) => (type === 'inline' ? content : type.replace('paragraph', 'p')));

  it('become blocks of their own, with the rest of the line as a title', () => {
    expect(tokens('> [!named] Title\n> body')).toEqual([
      'named_open', 'named_title_open', 'Title', 'named_title_close',
      'p_open', 'body', 'p_close', 'named_close',
    ]);
    expect(tokens('> [!named]')).toEqual([
      'named_open', 'named_title_open', '', 'named_title_close', 'named_close',
    ]);
  });

  it('are found at any depth, and other quotes stay quotes', () => {
    expect(tokens('> a\n>\n> > [!named] b\n>\n> c').filter(type => /quote|named_(open|close)/.test(type)))
      .toEqual(['blockquote_open', 'named_open', 'named_close', 'blockquote_close']);
    expect(tokens('> [!other] b\n> [!named] c')).toEqual([
      'blockquote_open', 'p_open', '[!other] b\n[!named] c', 'p_close', 'blockquote_close',
    ]);
  });

  it('say where in the source they are', () => {
    const [open, title,,, body] = parse('x\n\n> [!named] a\n> b').slice(3);
    expect([open.map, title.map, body.map]).toEqual([[2, 4], [2, 3], [3, 4]]);
  });

  it('are not made by text below an empty line, which is not written', () => {
    const { editor, destroy } = openEditor('> x', [quote]);
    editor.commands.setContent({
      type: 'doc',
      content: [{
        type: 'blockquote',
        content: [{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: '[!named] a' }] }],
      }],
    });
    const written = editor.markdown.get();
    destroy();
    expect(tokens(written).filter(type => /_open$/.test(type))).toEqual(['blockquote_open', 'p_open']);
  });
});
