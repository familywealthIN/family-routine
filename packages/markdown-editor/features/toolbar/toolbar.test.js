import { openEditor, readsAs, renderView, rewrite, select } from '../../testing';
import { clearFormatting } from './FormattingExtension';
import {
  applyLink, linkAroundCursor, linkTarget, readable, removeLink, toHref,
} from './links';
import toolbar from '.';

const mounted = [];
const open = (value) => {
  const opened = openEditor(value, [toolbar]);
  mounted.push(opened);
  return opened;
};
afterEach(() => mounted.splice(0).forEach(({ destroy }) => destroy()));

/** What typing `text` into an empty note leaves, as markdown. */
const typed = (text) => {
  const { editor, type } = open('');
  type(text);
  return editor.markdown.get();
};
const shown = editor => editor.state.doc.textContent;

describe('formatting typed as markdown', () => {
  test.each([
    ['**bold**', 'bold'],
    ['__bold__', 'bold'],
    ['*italic*', 'italic'],
    ['_italic_', 'italic'],
    ['~~gone~~', 'strike'],
    ['==bright==', 'highlight'],
    ['++under++', 'underline'],
    ['^up^', 'superscript'],
    ['~down~', 'subscript'],
    ['`code`', 'code'],
  ])('%s', (text, mark) => {
    const { editor, type } = open('');
    type(`A ${text}`);
    const word = text.replace(/[^a-z]/g, '');
    expect(editor.state.doc.toString()).toBe(`doc(paragraph("A ", ${mark}("${word}")))`);
    type(' z');
    expect(editor.state.doc.toString()).toBe(`doc(paragraph("A ", ${mark}("${word}"), " z"))`);
  });

  test.each([
    ['after a bracket', '(**a**)', '(**a**)', 'doc(paragraph("(", bold("a"), ")"))'],
    ['inside a word', 'H~2~O', 'H~2~O', 'doc(paragraph("H", subscript("2"), "O"))'],
    ['on several words', '*a b c*', '*a b c*', 'doc(paragraph(italic("a b c")))'],
    ['both at once', '***a***', '***a***', 'doc(paragraph(bold(italic("a"))))'],
    ['one inside another', '**a *b* c**', '**a *b* c**', null],
    ['around code', '**a `b` c**', '**a `b` c**', null],
    ['around a word with underscores', '*snake_case b*', '*snake_case b*', null],
    ['around an address', '~~see https://example.com/a~~', '~~see <https://example.com/a>~~', null],
    ['in Chinese', '中文**粗**', '中文**粗**', 'doc(paragraph("中文", bold("粗")))'],
  ])('%s', (name, text, markdown, doc) => {
    const { editor, type } = open('');
    type(text);
    expect(editor.markdown.get()).toBe(markdown);
    expect(shown(editor)).toBe(text.replace(/[*`~=]/g, ''));
    if (doc) expect(editor.state.doc.toString()).toBe(doc);
  });

  test.each([
    '2 * 3 * 4', '2*3*4', 'snake_case_name', 'a ** b **', '^_^ and ^_^', '5 ~ 6 ~ 7',
    'x == y == z', 'i++ + j++', '****', '**', '__init', '~5 to ~6', 'x^2 + y^2', '** a**',
    'C++ and D++', '`a*b` c*', '\\*a*',
  ])('leaves "%s" as it is, and the note says the same', (text) => {
    const { editor, type } = open('');
    type(text);
    expect(shown(editor)).toBe(text.replace(/`/g, ''));
    expect(renderView(editor.markdown.get(), [toolbar]).replace(/<\/?(p|code)>/g, '').trim())
      .toBe(text.replace(/`/g, ''));
  });

  it('does nothing in the address of a link', () => {
    const { editor, type } = open('');
    type('https://example.com/_a_b_ ');
    expect(shown(editor)).toBe('https://example.com/_a_b_ ');
  });

  it('is off in code', () => {
    const { editor, type } = open('```\nx\n```');
    editor.commands.focus('end');
    type(' **a** [a](example.com)');
    expect(shown(editor)).toContain(' **a** [a](example.com)');
  });

  it('works in a heading, a quote and between other words', () => {
    const { editor, type } = open('# One two\n\n> Three four');
    select(editor, 'One ', { cursor: true });
    type('**a**');
    select(editor, 'Three', { cursor: true });
    type(' ==b==');
    expect(editor.markdown.get()).toBe('# One **a**two\n\n> Three ==b== four');
  });

  test.each([
    ['**bold**', 'bold'],
    ['==https://example.com/a==', 'https://example.com/a'],
    ['H~2~', 'H2'],
    ['[a](example.com)', 'a'],
  ])('Backspace, or undo, brings %s back', (text, after) => {
    ['backspace', 'undo'].forEach((way) => {
      const { editor, press, type } = open('');
      type(text);
      expect(shown(editor)).toBe(after);
      if (way === 'undo') editor.commands.undo();
      else press('Backspace');
      expect(shown(editor)).toBe(text);
      expect(editor.state.selection.empty).toBe(true);
      expect(editor.state.selection.from).toBe(text.length + 1);
      expect(renderView(editor.markdown.get(), [toolbar]).replace(/<[^>]+>/g, '').trim()).toBe(text);
    });
  });

  it('gives Backspace back once something else is typed', () => {
    const { editor, press, type } = open('');
    type('**bold** x');
    press('Backspace');
    expect(shown(editor)).not.toContain('**');
  });

  it('links [text](address), and checks the address', () => {
    expect(typed('[a b](https://example.com/x)')).toBe('[a b](https://example.com/x)');
    expect(typed('[a](example.com)')).toBe('[a](https://example.com)');
    expect(typed('[a](https://en.wikipedia.org/wiki/A_(b))'))
      .toBe('[a](https://en.wikipedia.org/wiki/A_\\(b\\))');
    expect(typed('[**a** b](example.com)')).toBe('[**a** b](https://example.com)');
    // Text that has been a link is not typed into it.
    expect(typed('[a](example.com) b')).toBe('[a](https://example.com) b');
  });

  test.each(['[a](javascript:alert(1))', '![a](example.com)', '[ ](example.com)', '[a](word)', '[](example.com)'])(
    'does not link %s', (text) => {
      const { editor, type } = open('');
      type(text);
      expect(shown(editor)).toBe(text);
      expect(renderView(editor.markdown.get(), [toolbar])).not.toMatch(/<img|href="(?!http)/);
    },
  );
});

describe('addresses', () => {
  const { md } = openEditor('', [toolbar]).editor.markdown;

  test.each([
    ['example.com', 'https://example.com'],
    [' example.com/a?b=c#d ', 'https://example.com/a?b=c#d'],
    ['http://example.com', 'http://example.com'],
    ['//example.com', 'https://example.com'],
    ['localhost:3000/a', 'https://localhost:3000/a'],
    ['example.com:8080', 'https://example.com:8080'],
    ['a@example.com', 'mailto:a@example.com'],
    ['mailto:a@example.com', 'mailto:a@example.com'],
    ['tel:+44 20 7946 0000', 'tel:+442079460000'],
    ['+44 (20) 7946-0000', 'tel:+442079460000'],
    ['/goals', '/goals'],
    ['#today', '#today'],
    ['obsidian://open?vault=a', 'obsidian://open?vault=a'],
    ['https://example.com/a b', 'https://example.com/a%20b'],
  ])('%s is %s', (input, href) => {
    expect(toHref(md, input)).toBe(href);
  });

  test.each([
    '', '  ', 'word', 'two words', 'https://', 'note: buy milk',
    // eslint-disable-next-line no-script-url
    'javascript:alert(1)', 'JavaScript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)',
    'vbscript:x', 'file:///etc/passwd', 'data:text/html,<script>alert(1)</script>',
  ])('refuses "%s"', (input) => {
    expect(toHref(md, input)).toBe('');
  });

  it('shows them as a person would write them', () => {
    expect(readable(md, 'mailto:a@example.com')).toBe('a@example.com');
    expect(readable(md, 'https://example.com/%C3%A9')).toBe('https://example.com/é');
  });
});

describe('links', () => {
  const link = (editor, attrs) => applyLink(editor, linkTarget(editor.state), attrs);

  it('links the selected text without the spaces around it', () => {
    const { editor } = open('One two three');
    select(editor, ' two ');
    link(editor, { href: 'https://example.com' });
    expect(editor.markdown.get()).toBe('One [two](https://example.com) three');
  });

  it('keeps the formatting of the text', () => {
    const { editor } = open('One **two** three');
    select(editor, 'One two three');
    link(editor, { href: 'https://example.com' });
    expect(editor.markdown.get()).toBe('[One **two** three](https://example.com)');
  });

  it('adds a link with its text at the cursor, and types on after it', () => {
    const { editor, type } = open('');
    link(editor, { href: 'https://example.com', text: 'Here' });
    type(' x');
    expect(editor.markdown.get()).toBe('[Here](https://example.com) x');
  });

  it('writes an address that shows itself without brackets', () => {
    const { editor } = open('');
    link(editor, { href: 'https://example.com', text: 'https://example.com' });
    expect(editor.markdown.get()).toBe('https://example.com');
    expect(editor.isActive('link')).toBe(false);
    expect(linkTarget(editor.state).link.href).toBe('https://example.com');
  });

  it('changes the address of a whole link from a cursor or a part of it, and keeps its title', () => {
    [true, false].forEach((cursor) => {
      const { editor } = open('A [one two](https://a.com "T") b');
      select(editor, 'one', { cursor });
      link(editor, { href: 'https://b.com' });
      expect(editor.markdown.get()).toBe('A [one two](https://b.com "T") b');
    });
  });

  it('changes the text of a link and keeps how it looks', () => {
    const { editor } = open('[**one**](https://a.com)');
    select(editor, 'one', { cursor: true });
    link(editor, { href: 'https://a.com', text: 'two' });
    expect(editor.markdown.get()).toBe('[**two**](https://a.com)');
  });

  it('links across blocks, and undoes in one step', () => {
    const { editor } = open('One\n\nTwo');
    editor.commands.selectAll();
    link(editor, { href: 'https://a.com' });
    expect(editor.markdown.get()).toBe('[One](https://a.com)\n\n[Two](https://a.com)');
    editor.commands.undo();
    expect(editor.markdown.get()).toBe('One\n\nTwo');
  });

  it('has nothing to link in a code block', () => {
    const { editor } = open('```\ncode\n```');
    select(editor, 'code');
    expect(linkTarget(editor.state)).toBe(null);
    select(editor, 'code', { cursor: true });
    expect(linkTarget(editor.state)).toBe(null);
  });

  it('knows when the cursor is inside a link', () => {
    const { editor } = open('A [one](https://a.com) b');
    const { from, to } = select(editor, 'one');
    const at = (pos) => {
      editor.commands.setTextSelection(pos);
      return !!linkAroundCursor(editor.state);
    };
    expect([from, from + 1, to - 1, to].map(at)).toEqual([false, true, true, false]);
  });

  it('removes a link and leaves its text', () => {
    const { editor } = open('A [**one** two](https://a.com) b');
    select(editor, 'one', { cursor: true });
    removeLink(editor, linkTarget(editor.state));
    expect(editor.markdown.get()).toBe('A **one** two b');
  });
});

describe('an address that is not a link', () => {
  const remove = (value, text) => {
    const { editor, ...rest } = open(value);
    select(editor, text, { cursor: true });
    removeLink(editor, linkTarget(editor.state));
    return { editor, ...rest };
  };

  test.each([
    ['See https://example.com/a?b=1 now', 'https\\://example.com/a?b=1', 'example'],
    ['See www.example.com now', 'www\\.example.com', 'www'],
    ['See example.com now', 'example\\.com', 'example'],
    ['See a.b@example.com now', 'a\\.b@example.com', 'a.b@'],
    ['See [https://example.com](https://other.com) now', 'https\\://example.com', 'example'],
    ['**https://example.com**', 'https\\://example.com', 'example'],
  ])('%s', (value, written, cursor) => {
    const { editor, type } = remove(value, cursor);
    const markdown = editor.markdown.get();
    expect(markdown).toContain(written);
    // For the view, for the editor when it opens the note again, and written afresh.
    expect(renderView(markdown, [toolbar])).not.toContain('<a');
    expect(renderView(markdown)).not.toContain('<a');
    expect(renderView(markdown).replace(/<[^>]+>/g, '').trim()).toBe(shown(editor));
    expect(rewrite(markdown, [toolbar])).toBe(markdown);
    expect(readsAs(markdown, [toolbar])).toBe(editor.state.doc.toString());
    // And while its paragraph is being written in.
    editor.commands.focus('end');
    type(' then');
    expect(editor.state.doc.toString()).not.toContain('link(');
  });

  it('comes back with undo', () => {
    const { editor } = remove('See https://example.com now', 'example');
    editor.commands.undo();
    expect(editor.markdown.get()).toBe('See https://example.com now');
    expect(editor.state.doc.toString()).toContain('link(');
  });

  it('forgets the backslash once there is no address to break', () => {
    const { editor } = remove('See https://example.com now', 'example');
    const { from, to } = select(editor, '//example.com');
    editor.commands.deleteRange({ from, to });
    expect(editor.markdown.get()).toBe('See https: now');
    expect(editor.state.doc.toString()).toBe('doc(paragraph("See https: now"))');
  });

  it('never puts the backslash in code', () => {
    const { editor } = remove('See https://example.com now', 'example');
    select(editor, 'https://example.com');
    editor.commands.toggleMark('code');
    expect(editor.markdown.get()).toBe('See `https://example.com` now');
  });

  it('leaves other addresses in the paragraph alone', () => {
    const { editor } = remove('https://a.com and https://b.com', 'a.com');
    expect(editor.markdown.get()).toBe('https\\://a.com and https://b.com');
    expect(renderView(editor.markdown.get()).match(/<a /g)).toHaveLength(1);
  });

  it('keeps other escapes as text', () => {
    ['1\\. a', '\\*a\\*', 'a\\: b', '\\https://a.com'].forEach((markdown) => {
      expect(readsAs(markdown, [toolbar])).toBe(readsAs(markdown));
    });
  });

  it('links again when asked to', () => {
    const { editor } = remove('https://a.com', 'a.com');
    select(editor, 'https://a.com');
    applyLink(editor, linkTarget(editor.state), { href: 'https://a.com' });
    expect(editor.markdown.get()).toBe('https://a.com');
  });
});

describe('pasting an address', () => {
  /** `clipboardData` is all ProseMirror and the feature read of a paste. */
  const paste = (editor, text) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    event.clipboardData = {
      getData: type => (type === 'text/plain' ? text : ''), types: ['text/plain'], files: [], items: [],
    };
    editor.view.dom.dispatchEvent(event);
    return event;
  };

  it('links the selected text, as one undo step', () => {
    const { editor } = open('One two three');
    select(editor, 'two');
    paste(editor, 'https://example.com/a\n');
    expect(editor.markdown.get()).toBe('One [two](https://example.com/a) three');
    expect(editor.state.selection.empty).toBe(true);
    editor.commands.undo();
    expect(editor.markdown.get()).toBe('One two three');
  });

  it('replaces what is selected when it is not an address, or is one already', () => {
    [['One two', 'two', 'buy milk', 'One buy milk'],
      ['One two', 'two', 'https://a.com and more', 'One https://a.com and more'],
      ['https://a.com', 'https://a.com', 'https://b.com', 'https://b.com'],
    ].forEach(([value, selected, pasted, after]) => {
      const { editor } = open(value);
      select(editor, selected);
      paste(editor, pasted);
      expect(editor.markdown.get()).toBe(after);
    });
  });

  it('is plain text in code and at a cursor', () => {
    const { editor } = open('A `code` b');
    select(editor, 'code');
    paste(editor, 'https://a.com');
    expect(shown(editor)).toBe('A https://a.com b');
    const other = open('```\nx\n```').editor;
    select(other, 'x');
    paste(other, 'https://a.com');
    expect(other.markdown.get()).toBe('```\nhttps://a.com\n```');
  });
});

describe('clear formatting', () => {
  it('takes off every mark, across blocks, and keeps links', () => {
    const { editor } = open('**a** ==b== ~~[c](https://a.com)~~\n\n> `d` ++e++');
    editor.commands.selectAll();
    clearFormatting(editor);
    expect(editor.markdown.get()).toBe('a b [c](https://a.com)\n\n> d e');
  });

  it('goes back to plain at a cursor in bold text', () => {
    const { editor, type } = open('**bold**');
    select(editor, 'bold', { cursor: true });
    clearFormatting(editor);
    type(' x');
    expect(editor.markdown.get()).toBe('**bold** x');
  });
});
