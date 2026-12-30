import { NodeSelection } from '@tiptap/pm/state';
import { undo } from '@tiptap/pm/history';
import { openEditor, select } from '../../testing';
import { pickItem, shownMenu } from './SlashExtension';
import { formatDate, suggestDates } from './dates';
import { searchEmoji } from './emoji';
import slash from '.';

const TUESDAY = new Date(2026, 11, 29, 23, 30);

/** Blocks another feature would bring, to see that all of `context.blocks` is used. */
const extras = {
  name: 'extras',
  blocks: [
    { id: 'todo', title: 'To-do list', keywords: ['task', 'checkbox'], group: 'Lists', order: 20, command: chain => chain },
    { id: 'image', title: 'Image', keywords: ['photo'], group: 'Media', order: 5, shortcut: 'Mod-Alt-9', command: chain => chain },
    { id: 'raw', title: 'Raw', markdown: '~~~', order: 95, command: chain => chain.setNode('rawBlock') },
  ],
};

describe('slash', () => {
  let page;

  const open = (value = '', features = [slash], context = { now: () => TUESDAY }) => {
    page = openEditor(value, features, { context });
    page.editor.commands.focus('end');
    return page;
  };
  const shown = () => shownMenu(page.editor.state);
  const menu = () => (shown() ? shown().menu : null);
  const ids = () => (shown() ? shown().items.map(({ id }) => id) : null);
  const pick = (id = ids()[0]) => pickItem(page.editor, shown().items.find(item => item.id === id));
  const markdown = () => page.editor.markdown.get();

  afterEach(() => page && page.destroy());

  describe('when a menu opens', () => {
    it.each([
      ['at the start of an empty note', '', '/', 'blocks'],
      ['after a space', 'some words', ' /', 'blocks'],
      ['in a heading', '# Title', ' /', 'blocks'],
      ['in a quote', '> words', ' /', 'blocks'],
      ['for an emoji', 'some', ' :sm', 'emoji'],
      ['for an emoji in brackets', 'some', ' (:sm', 'emoji'],
      ['for an emoji right after another', 'some 🎉', ':sm', 'emoji'],
      ['for a thumbs up by its odd name', 'some', ' :+1', 'emoji'],
      ['for a date', 'due', ' @', 'dates'],
      ['for a date in quotes', 'due', ' "@tom', 'dates'],
    ])('opens %s', (name, value, typed, expected) => {
      open(value);
      page.type(typed);
      expect(menu()).toBe(expected);
    });

    it.each([
      ['inside a word', 'and', '/or'],
      ['in a URL', 'see', ' https://a.b/c/d'],
      ['in a fraction', '1', '/2'],
      ['before a space', 'this', ' / that'],
      ['for a path', 'cd', ' /usr/bin'],
      ['for a time', 'at', ' 10:30'],
      ['for a time with letters', 'at', ' 10:am'],
      ['for two colons', 'std', ' ::string'],
      ['for a label', 'note', ':this'],
      ['for a smiley', 'fun', ' :) :D :'],
      ['for one letter', 'fun', ' :s'],
      ['for an email address', 'me', '@today.com'],
      ['for a lone at sign', 'lunch', ' @ today'],
      ['for a handle', 'ask', ' @john'],
      ['in a code block', '```\nls\n```', ' /'],
      ['in inline code', '`ls `', '/'],
    ])('does not open %s', (name, value, typed) => {
      open(value);
      page.type(typed);
      expect(menu()).toBe(null);
    });

    it('opens after a line break', () => {
      open('one');
      page.editor.commands.setHardBreak();
      page.type('/');
      expect(menu()).toBe('blocks');
    });

    it('does not open for text that is pasted, undone into place, set or clicked on', () => {
      open('one');
      const { view } = page.editor;
      view.dispatch(view.state.tr.insertText(' /').setMeta('uiEvent', 'paste'));
      expect(menu()).toBe(null);

      page.editor.markdown.set('two /');
      page.editor.commands.focus('end');
      expect(menu()).toBe(null);

      page.type('x');
      page.editor.commands.undo();
      expect(markdown()).toBe('two /');
      expect(menu()).toBe(null);
    });

    it('does not open when the editor is read only', () => {
      open('');
      page.editor.setEditable(false);
      page.editor.commands.insertContent('/');
      expect(menu()).toBe(null);
    });
  });

  describe('when a menu closes', () => {
    it('stays closed for the same text after Escape, and opens for the next slash', () => {
      open('');
      page.type('/hea');
      expect(page.press('Escape').defaultPrevented).toBe(true);
      expect(menu()).toBe(null);
      page.type('d');
      expect(menu()).toBe(null);
      page.press('Backspace');
      page.editor.commands.setTextSelection(2);
      page.editor.commands.focus('end');
      expect(menu()).toBe(null);
      expect(markdown()).toBe('/head');
      expect(page.press('Escape').defaultPrevented).toBe(false);
      page.type(' /');
      expect(menu()).toBe('blocks');
    });

    it('says there are no matches, then gives up', () => {
      open('');
      page.type('/hex');
      expect(ids()).toEqual([]);
      page.type('yz');
      expect(menu()).toBe('blocks');
      page.type('w');
      expect(menu()).toBe(null);
      page.editor.commands.setContent(page.editor.markdown.parse(''));
      page.type('/qq');
      expect(ids()).toEqual([]);
      page.type(' ');
      expect(menu()).toBe(null);
      page.type('/');
      expect(menu()).toBe('blocks');
    });

    it('comes back when a typo is taken out in time', () => {
      open('');
      page.type('/quox');
      expect(ids()).toEqual([]);
      const { from } = page.editor.state.selection;
      page.editor.commands.deleteRange({ from: from - 1, to: from });
      expect(ids()).toEqual(['quote']);
    });

    it.each([
      ['its character is deleted', editor => editor.commands.deleteRange({ from: 5, to: 7 })],
      ['the cursor leaves it', editor => editor.commands.setTextSelection(2)],
      ['text is selected', editor => editor.commands.selectAll()],
      ['the note is replaced', editor => editor.markdown.set('other')],
      ['the line is split', editor => editor.commands.splitBlock()],
    ])('closes when %s', (name, change) => {
      open('one');
      page.type(' /h');
      expect(menu()).toBe('blocks');
      change(page.editor);
      expect(menu()).toBe(null);
    });

    it('keeps out of the way when nothing matches an emoji or a date', () => {
      open('');
      page.type(':smixx');
      expect(menu()).toBe(null);
      expect(page.press('Escape').defaultPrevented).toBe(false);
    });
  });

  describe('blocks', () => {
    it('lists every block by group, in order', () => {
      open('', [slash, extras]);
      page.type('/');
      expect(shown().items.map(({ id, group }) => `${group}: ${id}`)).toEqual([
        'Media: image',
        'Basic blocks: text', 'Basic blocks: heading1', 'Basic blocks: heading2', 'Basic blocks: heading3',
        'Basic blocks: quote', 'Basic blocks: divider', 'Basic blocks: raw',
        'Lists: todo',
      ]);
      const right = id => shown().items.find(item => item.id === id).shortcut;
      expect(right('heading2')).toBe('##');
      expect(right('image')).toMatch(/9$/);
    });

    it('leaves out keyboard shortcuts on touch', () => {
      open('', [slash, extras], { isTouch: true });
      page.type('/');
      expect(shown().items.map(({ shortcut }) => shortcut).filter(Boolean)).toEqual(['#', '##', '###', '>', '---', '~~~']);
    });

    it.each([
      ['a title', '/quo', ['quote']],
      ['any case', '/QUO', ['quote']],
      ['a title without its hyphen', '/todo', ['todo']],
      ['the start of a title before a keyword', '/t', ['text', 'todo', 'heading1', 'heading2', 'heading3']],
      ['a later word', '/li', ['todo', 'divider']],
      ['a keyword', '/photo', ['image']],
      ['a title with a space', '/heading 2', ['heading2']],
      ['letters in order', '/dvdr', ['divider']],
    ])('finds by %s', (name, typed, expected) => {
      open('', [slash, extras]);
      page.type(typed);
      expect(ids()).toEqual(expected);
    });

    it('turns an empty line into the block, and undo brings the words back', () => {
      open('one\n\ntwo');
      page.press('Enter');
      page.type('/h2');
      pick();
      page.type('Title');
      expect(markdown()).toBe('one\n\ntwo\n\n## Title');
      expect(menu()).toBe(null);
      page.editor.commands.undo();
      page.editor.commands.undo();
      expect(markdown()).toBe('one\n\ntwo\n\n/h2');
      expect(menu()).toBe(null);
    });

    it('keeps the text around it and goes below', () => {
      open('some words\n\nlast');
      select(page.editor, 'some', { cursor: true });
      page.type(' /quote');
      pick();
      page.type('said');
      expect(markdown()).toBe('some  words\n\n> said\n\nlast');
    });
  });

  describe('opened by a button', () => {
    it('opens where the cursor is, with nothing typed, and filters', () => {
      open('some words');
      page.editor.emit('openBlocks');
      expect(menu()).toBe('blocks');
      expect(ids()).toHaveLength(6);
      page.type('div');
      expect(ids()).toEqual(['divider']);
      pick();
      expect(markdown()).toMatch(/^some words\n\n---/);
    });

    it('needs no space before it, and finds the block below a selected one', () => {
      open('one\n\n---\n\ntwo');
      const { view } = page.editor;
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 5)));
      page.editor.emit('openBlocks');
      pick('heading1');
      page.type('Title');
      expect(markdown()).toBe('one\n\n---\n\n# Title\n\ntwo');
    });

    it('leaves the line as it was on Escape', () => {
      open('one');
      page.editor.emit('openBlocks');
      page.press('Escape');
      expect(menu()).toBe(null);
      expect(markdown()).toBe('one');
      expect(page.changes).toEqual([]);
    });

    it('closes on Backspace with nothing typed', () => {
      open('one');
      page.editor.emit('openBlocks');
      page.editor.commands.deleteRange({ from: 3, to: 4 });
      expect(menu()).toBe(null);
    });

    it('still takes a slash typed out of habit', () => {
      open('');
      page.editor.emit('openBlocks');
      page.type('/quo');
      expect(ids()).toEqual(['quote']);
      pick();
      page.type('said');
      expect(markdown()).toBe('> said');
    });

    it('does nothing in code, where there can be no blocks', () => {
      open('~~~\nraw\n~~~', [slash, extras]);
      page.editor.commands.setNode('rawBlock');
      page.editor.emit('openBlocks');
      expect(menu()).toBe(null);
    });

    it('offers well known emoji first, and any by name', () => {
      open('fun');
      page.editor.emit('openEmoji');
      expect(ids().slice(0, 3)).toEqual(['smile', 'joy', 'heart']);
      page.type('r');
      expect(ids().length).toBeGreaterThan(5);
      page.type('ocket');
      pick();
      expect(markdown()).toBe('fun🚀');
    });
  });

  describe('emoji', () => {
    it('puts in the character, not its name, and reads it back', () => {
      open('well done');
      page.type(' :tad');
      expect(ids()).toEqual(['tada']);
      pick();
      expect(markdown()).toBe('well done 🎉');
      page.editor.commands.undo();
      expect(markdown()).toBe('well done :tad');
    });

    it('keeps the style of the text it is in', () => {
      open('**well done**');
      page.editor.commands.toggleBold();
      page.editor.commands.toggleBold();
      page.type(' :tad');
      pick();
      expect(markdown()).toBe('**well done 🎉**');
    });

    it('ranks the usual ones first and finds words inside a name', () => {
      expect(searchEmoji('sm')[0]).toEqual({ name: 'smile', character: '😄' });
      expect(searchEmoji('hear')[0].name).toBe('heart');
      expect(searchEmoji('thumbs_up')[0].character).toBe('👍');
      expect(searchEmoji('+1')[0].character).toBe('👍');
      expect(searchEmoji('check')[0].name).toBe('white_check_mark');
      expect(searchEmoji('zzzz')).toEqual([]);
    });

    it.each([
      ['smile', 'so :smile:', 'so 😄'],
      ['+1', ':+1:', '👍'],
      ['white_check_mark', '(:white_check_mark:', '(✅'],
      ['100, which no menu opens for', ':100:', '💯'],
      ['no emoji at all', ':nothing_like_it:', ':nothing_like_it:'],
      ['an object property', ':constructor:', ':constructor:'],
      ['a time', '10:30:15', '10:30:15'],
      ['two colons', '::smile:', '::smile:'],
    ])('replaces %s typed in full', (name, typed, expected) => {
      open('');
      page.type(typed);
      expect(page.editor.state.doc.textContent).toBe(expected);
      expect(menu()).toBe(null);
    });

    it('gives the typed name back on undo', () => {
      open('');
      page.type('so :smile:');
      page.editor.commands.undo();
      // Escaped, or it would be read back as the emoji.
      expect(markdown()).toBe('so \\:smile:');
    });

    it('is left alone in code', () => {
      open('`a `');
      page.type(':smile:');
      expect(page.editor.state.doc.textContent).toBe('a :smile:');
    });
  });

  describe('dates', () => {
    const first = (text, now = TUESDAY) => {
      const [found] = suggestDates(text, now);
      return found ? formatDate(found.date) : null;
    };

    it('puts in plain text', () => {
      open('due');
      page.type(' @today');
      pick();
      expect(markdown()).toBe('due Tue, 29 Dec 2026');
      page.type('.');
      expect(markdown()).toBe('due Tue, 29 Dec 2026.');
    });

    it('keeps going through spaces while something matches', () => {
      open('due');
      page.type(' @in 3 days');
      expect(ids()).toEqual(['In 3 days']);
      pick();
      expect(markdown()).toBe('due Fri, 1 Jan 2027');
    });

    it('offers the nearest days before anything is typed', () => {
      expect(suggestDates('', TUESDAY).slice(0, 4).map(({ title, note }) => `${title}: ${note}`)).toEqual([
        'Today: Tue, 29 Dec 2026',
        'Tomorrow: Wed, 30 Dec 2026',
        'Yesterday: Mon, 28 Dec 2026',
        'Thursday: Thu, 31 Dec 2026',
      ]);
    });

    it.each([
      ['tod', 'Tue, 29 Dec 2026'],
      ['tmr', 'Wed, 30 Dec 2026'],
      ['yesterday', 'Mon, 28 Dec 2026'],
      ['fri', 'Fri, 1 Jan 2027'],
      ['Tuesday', 'Tue, 5 Jan 2027'],
      ['next fri', 'Fri, 8 Jan 2027'],
      ['next tuesday', 'Tue, 5 Jan 2027'],
      ['this fri', 'Fri, 1 Jan 2027'],
      ['last fri', 'Fri, 25 Dec 2026'],
      ['next month', 'Fri, 29 Jan 2027'],
      ['in 2 weeks', 'Tue, 12 Jan 2027'],
      ['in a month', 'Fri, 29 Jan 2027'],
      ['in 2 months', 'Sun, 28 Feb 2027'],
      ['3 days ago', 'Sat, 26 Dec 2026'],
      ['31', 'Thu, 31 Dec 2026'],
      ['5 jan', 'Tue, 5 Jan 2027'],
      ['Jan 5th', 'Tue, 5 Jan 2027'],
      ['5 January 2030', 'Sat, 5 Jan 2030'],
      ['dec 29, 2026', 'Tue, 29 Dec 2026'],
      ['tue, 29 dec 2026', 'Tue, 29 Dec 2026'],
      ['29/12/2026', 'Tue, 29 Dec 2026'],
      ['29.12.26', 'Tue, 29 Dec 2026'],
      ['12/29/2026', 'Tue, 29 Dec 2026'],
      ['2026-12-29', 'Tue, 29 Dec 2026'],
      ['29 feb', 'Tue, 29 Feb 2028'],
      ['31 feb', null],
      ['29/02/2027', null],
      ['32', null],
      ['5pm', null],
      ['bob', null],
      ['company.com', null],
    ])('reads "%s"', (text, expected) => {
      expect(first(text)).toBe(expected);
    });

    it('offers both readings of a date that has two', () => {
      expect(suggestDates('3/4/2027', TUESDAY).map(({ title }) => title)).toEqual(['Sat, 3 Apr 2027', 'Thu, 4 Mar 2027']);
    });

    it('offers this week\'s day under "next"', () => {
      expect(suggestDates('next fri', TUESDAY).map(({ title, note }) => `${title}: ${note}`)).toEqual([
        'Next Friday: Fri, 8 Jan 2027', 'Friday: Fri, 1 Jan 2027',
      ]);
    });

    it.each([
      ['just after midnight', new Date(2026, 11, 29, 0, 1)],
      ['just before midnight', new Date(2026, 11, 29, 23, 59)],
    ])('is on the person\'s own day %s', (name, now) => {
      expect(first('today', now)).toBe('Tue, 29 Dec 2026');
      expect(first('tomorrow', now)).toBe('Wed, 30 Dec 2026');
    });

    it('counts whole days across a clock change, whenever it is', () => {
      // Every day of a year, so it covers the changes of any zone this runs in.
      for (let i = 0; i < 365; i += 1) {
        const now = new Date(2026, 0, 1 + i, 0, 30);
        const expected = new Date(2026, 0, 2 + i, 12);
        expect(first('tomorrow', now)).toBe(formatDate(expected));
        const typed = `${expected.getFullYear()}-${expected.getMonth() + 1}-${expected.getDate()}`;
        expect(suggestDates(typed, now)[0].note).toBe('Tomorrow');
      }
    });
  });

  it('leaves undo history as one step per pick', () => {
    open('');
    page.type('/div');
    pick();
    const { view } = page.editor;
    undo(view.state, view.dispatch);
    expect(markdown()).toBe('/div');
  });
});
