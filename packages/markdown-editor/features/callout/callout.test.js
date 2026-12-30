/* eslint-env jest */
import { BulletList, ListItem } from '@tiptap/extension-list';
import {
  openEditor, readsAs, renderView, rewrite, select,
} from '../../testing';
import { insertBlock, turnInto } from '../../core/blocks';
import callout from '.';

/** Just enough of a list to nest things in. */
const list = {
  name: 'list',
  tokens: { bullet_list: { block: 'bulletList' }, list_item: { block: 'listItem' } },
  nodes: {
    bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
    listItem: (state, node) => state.renderContent(node),
  },
  extensions: () => [BulletList, ListItem],
};
const all = [callout, list];

let opened = [];
const open = (value) => {
  opened.push(openEditor(value, all));
  return opened[opened.length - 1];
};
afterEach(() => {
  opened.forEach(({ destroy }) => destroy());
  opened = [];
});

const reads = markdown => readsAs(markdown, all);
/** Without the empty line the core keeps at the end of every document. */
const outline = ({ editor }) => editor.state.doc.toString().replace(/, paragraph\)$/, ')');
const kind = ({ editor }) => {
  let found = null;
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'callout') found = node.attrs.kind;
  });
  return found;
};
const blockNamed = ({ editor }, name) => editor.features.blocks.find(({ id }) => id === name);

function selectAcross(editor, from, to) {
  const start = select(editor, from).from;
  const { to: end } = select(editor, to);
  editor.commands.setTextSelection({ from: start, to: end });
}

/** The line the cursor is in, with `|` where it is. */
function cursor({ editor }) {
  const { $from, empty } = editor.state.selection;
  const text = $from.parent.textContent;
  return empty ? `${text.slice(0, $from.parentOffset)}|${text.slice($from.parentOffset)}` : null;
}

/** An editor with the cursor where `|` stands in the markdown. */
function at(markdown) {
  const opener = open(markdown.replace('|', '◊'));
  const { from } = select(opener.editor, '◊');
  opener.editor.view.dispatch(opener.editor.state.tr.delete(from, from + 1));
  return opener;
}

describe('callouts in markdown', () => {
  it.each([
    ['of each kind', ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']
      .map(name => `> [!${name}]\n> text`).join('\n\n')],
    ['with nothing in it', '> [!NOTE]'],
    ['with nothing in it between others', 'above\n\n> [!NOTE]\n\nbelow'],
    ['with line breaks', '> [!NOTE]\n> one\n> two\n>\n> three'],
    ['starting with a list', '> [!TIP]\n>\n> - one\n> - two'],
    ['starting with a heading', '> [!TIP]\n>\n> ## Heading'],
    ['starting with a rule', '> [!TIP]\n>\n> ---'],
    ['starting with a quote', '> [!TIP]\n>\n> > quote'],
    ['starting with code', '> [!TIP]\n>\n> ```\n> code\n>\n> > more\n> ```'],
    ['in a callout', '> [!NOTE]\n> one\n>\n> > [!TIP]\n> > two\n>\n> three'],
    ['first in a callout', '> [!NOTE]\n>\n> > [!TIP]\n> > two'],
    ['in a quote', '> quote\n>\n> > [!TIP]\n> > two'],
    ['first in a quote', '> > [!TIP]\n> > two'],
    ['in a list item', '- item\n\n  > [!TIP]\n  > two'],
    ['two in a row', '> [!NOTE]\n> one\n\n> [!NOTE]\n> two'],
    ['with empty lines between others', '> [!NOTE]\n> one\n>\n>\n>\n> two'],
  ])('writes one %s the way it reads it', (name, markdown) => {
    expect(rewrite(markdown, all)).toBe(markdown);
  });

  it('reads the kind in any letter case, and keeps the source until it is edited', () => {
    const source = '> [!Tip]  \nlazy';
    const opener = open(source);
    expect(outline(opener)).toBe('doc(callout(paragraph("lazy")))');
    expect(kind(opener)).toBe('tip');
    expect(opener.editor.markdown.get()).toBe(source);
    expect(rewrite(source, all)).toBe('> [!TIP]\n> lazy');
  });

  it.each([
    '> [!OTHER]\n> text', '> [!NOTE] Title\n> text', '> [NOTE]\n> text', '> text\n> [!NOTE]',
  ])('leaves %j a quote with its text', (markdown) => {
    expect(reads(markdown)).toMatch(/^doc\(blockquote\(paragraph\(/);
    expect(rewrite(markdown, all).replace(/\\/g, '')).toBe(markdown);
  });

  it.each([
    '- not a list', '# not a heading', '===', '---', '| a |', '[!TIP]', ': colon', '```',
    '[x]: y', '    indented', '> no quote',
  ])('keeps the first line %j as text', (line) => {
    const { editor } = open('> [!NOTE]\n> body');
    select(editor, 'body');
    editor.view.dispatch(editor.state.tr.insertText(line));
    const again = open(editor.markdown.get());
    expect(outline(again)).toBe(`doc(callout(paragraph(${JSON.stringify(line.trim())})))`);
    expect(kind(again)).toBe('note');
  });

  it('keeps a quote whose text looks like a callout a quote', () => {
    const { editor } = open('> \\[!NOTE]\n> x');
    select(editor, 'x');
    editor.view.dispatch(editor.state.tr.insertText('y'));
    expect(reads(editor.markdown.get())).toMatch(/^doc\(blockquote\(paragraph\("\[!NOTE\]"/);
  });

  it('writes the text of one that starts with an empty line', () => {
    const { editor } = open('> [!NOTE]\n> one');
    editor.view.dispatch(editor.state.tr.insert(1, editor.schema.nodes.paragraph.create()));
    expect(editor.markdown.get()).toBe('> [!NOTE]\n> one');
  });
});

describe('callouts in the view', () => {
  it('name their kind and show its icon', () => {
    const html = renderView('> [!warning]\n> **hot**', all);
    expect(html).toContain('data-callout="warning" role="note" aria-label="Warning"');
    expect(html).toContain('aria-hidden="true"><span class="rn-md-icon">warning</span></span>');
    expect(html).toContain('<p><strong>hot</strong></p>');
  });

  it('keep the height of a line when they are empty', () => {
    expect(renderView('> [!NOTE]', all)).toContain('rn-md-blank');
  });
});

describe('typing', () => {
  it.each([
    ['!!! ', 'note'], ['> [!note] ', 'note'], ['> [!TIP] ', 'tip'], ['> [!Important] ', 'important'],
  ])('%j makes one', (text, wanted) => {
    const opener = open('');
    opener.type(`${text}a`);
    expect(outline(opener)).toBe('doc(callout(paragraph("a")))');
    expect(kind(opener)).toBe(wanted);
  });

  it('the name of a kind and Enter makes one', () => {
    const opener = open('');
    opener.type('> [!tip]');
    opener.press('Enter');
    opener.type('a');
    expect(opener.editor.markdown.get()).toBe('> [!TIP]\n> a');
  });

  it('keeps the text after the cursor', () => {
    const opener = at('|text');
    opener.type('!!! ');
    expect(opener.editor.markdown.get()).toBe('> [!NOTE]\n> text');
    expect(cursor(opener)).toBe('|text');
  });

  it('does not join the callout above', () => {
    const opener = at('> [!TIP]\n> one\n\n|two');
    opener.type('!!! ');
    expect(opener.editor.markdown.get()).toBe('> [!TIP]\n> one\n\n> [!NOTE]\n> two');
  });

  it('below a quote leaves that quote alone', () => {
    const opener = at('> quote\n\n|');
    opener.type('> [!tip] a');
    expect(opener.editor.markdown.get()).toBe('> quote\n\n> [!TIP]\n> a');
  });

  it('in the first line of a quote with more takes all of it', () => {
    const opener = at('> |one\n>\n> two');
    opener.type('[!tip] ');
    expect(opener.editor.markdown.get()).toBe('> [!TIP]\n> one\n>\n> two');
  });

  it('in the first line of a callout changes its kind', () => {
    const opener = at('> [!NOTE]\n> |one');
    opener.type('[!tip] ');
    expect(opener.editor.markdown.get()).toBe('> [!TIP]\n> one');
  });

  it.each([
    ['', '[!note] '], ['', '> [!other] '], ['> [!NOTE]\n> one\n>\n> |two\n>\n> three', '[!tip] '],
  ])('in %j, %j is only text', (markdown, text) => {
    const opener = markdown ? at(markdown) : open('');
    const before = kind(opener);
    opener.type(text);
    expect(kind(opener)).toBe(before);
    expect(opener.editor.state.doc.textContent).toContain(text.replace('> ', ''));
  });

  it('makes one inside another, and in a list item', () => {
    const inside = at('> [!TIP]\n> one\n>\n> |two');
    inside.type('!!! ');
    expect(inside.editor.markdown.get()).toBe('> [!TIP]\n> one\n>\n> > [!NOTE]\n> > two');
    const item = at('- |one');
    item.type('!!! ');
    // An item starts with a line of text, so there is no room for one here.
    expect(outline(item)).toBe('doc(bulletList(listItem(paragraph("!!! one"))))');
  });

  it('Backspace right after takes it back', () => {
    const opener = open('');
    opener.type('!!! ');
    opener.press('Backspace');
    expect(outline(opener)).toBe('doc(paragraph("!!! "))');
  });
});

describe('Enter', () => {
  it('on an empty last line leaves', () => {
    const opener = at('> [!NOTE]\n> one|\n\nbelow');
    opener.press('Enter');
    opener.press('Enter');
    expect(outline(opener)).toBe(
      'doc(callout(paragraph("one")), paragraph, paragraph("below"))',
    );
    expect(opener.editor.state.selection.$from.depth).toBe(1);
  });

  it('in an empty callout turns it to text', () => {
    const opener = at('> [!NOTE]\n> |');
    opener.press('Enter');
    expect(outline(opener)).toBe('doc(paragraph)');
  });

  it('on an empty line between others stays inside', () => {
    const opener = at('> [!NOTE]\n> one|\n>\n> two');
    opener.press('Enter');
    opener.press('Enter');
    expect(outline(opener)).toBe(
      'doc(callout(paragraph("one"), paragraph, paragraph, paragraph("two")))',
    );
    expect(cursor(opener)).toBe('|');
    expect(opener.editor.state.selection.$from.index(1)).toBe(2);
  });

  it('leaves an inner callout for the outer one', () => {
    const opener = at('> [!NOTE]\n> one\n>\n> > [!TIP]\n> > two|');
    opener.press('Enter');
    opener.press('Enter');
    opener.type('three');
    expect(opener.editor.markdown.get()).toBe('> [!NOTE]\n> one\n>\n> > [!TIP]\n> > two\n>\n> three');
  });
});

describe('Backspace', () => {
  it('at the start of the first line unwraps it and keeps the rest', () => {
    const opener = at('zero\n\n> [!NOTE]\n> |one\n>\n> - item\n\nafter');
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toBe('zero\n\none\n\n- item\n\nafter');
    expect(cursor(opener)).toBe('|one');
    opener.editor.commands.undo();
    expect(opener.editor.markdown.get()).toBe('zero\n\n> [!NOTE]\n> one\n>\n> - item\n\nafter');
  });

  it('in an empty callout leaves an empty line', () => {
    const opener = at('> [!NOTE]\n> |');
    opener.press('Backspace');
    expect(outline(opener)).toBe('doc(paragraph)');
  });

  it('at the start of a later line joins it to the one above', () => {
    const opener = at('> [!NOTE]\n> one\n>\n> |two');
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toBe('> [!NOTE]\n> onetwo');
  });

  it('in a list that comes first takes the item out of the list', () => {
    const opener = at('> [!NOTE]\n>\n> - |one\n> - two');
    opener.press('Backspace');
    expect(outline(opener)).toMatch(/^doc\(callout\(/);
    expect(opener.editor.state.doc.textContent).toBe('onetwo');
  });
});

describe('selections across the edge', () => {
  const cut = (markdown, from, to) => {
    const opener = open(markdown);
    selectAcross(opener.editor, from, to);
    opener.press('Backspace');
    return opener;
  };

  it('from above to inside', () => {
    const opener = cut('zero\n\n> [!NOTE]\n> one\n>\n> two', 'ero', 'on');
    expect(opener.editor.state.doc.textContent).toBe('zetwo');
    opener.editor.commands.undo();
    expect(opener.editor.markdown.get()).toBe('zero\n\n> [!NOTE]\n> one\n>\n> two');
  });

  it('from inside to below', () => {
    expect(cut('> [!NOTE]\n> one\n\nbelow', 'ne', 'be').editor.markdown.get())
      .toBe('> [!NOTE]\n> olow');
  });

  it('all of it', () => {
    const opener = open('> [!NOTE]\n> one\n>\n> two');
    opener.editor.commands.selectAll();
    opener.press('Backspace');
    expect(opener.editor.state.doc.textContent).toBe('');
    opener.press('Backspace');
    expect(outline(opener)).toBe('doc(paragraph)');
  });
});

describe('from a menu', () => {
  it('takes in all the selected blocks, and gives them back', () => {
    const opener = open('one\n\n- two\n- three\n\nfour');
    selectAcross(opener.editor, 'one', 'three');
    turnInto(opener.editor, blockNamed(opener, 'callout'));
    expect(opener.editor.markdown.get()).toBe('> [!NOTE]\n> one\n>\n> two\n>\n> three\n\nfour');
    opener.editor.commands.undo();
    expect(opener.editor.markdown.get()).toBe('one\n\n- two\n- three\n\nfour');
  });

  it('goes back to text from its first line', () => {
    const opener = at('> [!WARNING]\n> one|\n>\n> two');
    turnInto(opener.editor, blockNamed(opener, 'text'));
    expect(opener.editor.markdown.get()).toBe('one\n\ntwo');
  });

  it('changes only the line it is on further down', () => {
    const opener = at('> [!WARNING]\n> one\n>\n> two|');
    turnInto(opener.editor, blockNamed(opener, 'heading2'));
    expect(opener.editor.markdown.get()).toBe('> [!WARNING]\n> one\n>\n> ## two');
  });

  it('leaves one that is a callout already as it is', () => {
    const opener = at('> [!WARNING]\n> one|');
    turnInto(opener.editor, blockNamed(opener, 'callout'));
    expect(opener.editor.markdown.get()).toBe('> [!WARNING]\n> one');
  });

  it('is inserted below a line with text', () => {
    const opener = at('text|');
    insertBlock(opener.editor, blockNamed(opener, 'callout'));
    opener.type('a');
    expect(opener.editor.markdown.get()).toBe('text\n\n> [!NOTE]\n> a');
  });

  it('takes other blocks in its empty first line', () => {
    const opener = at('> [!TIP]\n> |');
    insertBlock(opener.editor, blockNamed(opener, 'heading2'));
    opener.type('a');
    expect(opener.editor.markdown.get()).toBe('> [!TIP]\n>\n> ## a');
  });
});

describe('copying', () => {
  const copyInto = (source, from, to, target) => {
    const one = open(source);
    selectAcross(one.editor, from, to);
    const { dom } = one.editor.view.serializeForClipboard(one.editor.state.selection.content());
    const other = at(target);
    other.editor.view.pasteHTML(dom.innerHTML, new Event('paste'));
    return other.editor.markdown.get();
  };

  it('a whole callout keeps its kind', () => {
    expect(copyInto('above\n\n> [!TIP]\n> one\n\nbelow', 'above', 'below', '|'))
      .toBe('above\n\n> [!TIP]\n> one\n\nbelow');
  });

  it('words from inside does not take the callout along', () => {
    expect(copyInto('> [!TIP]\n> some words', 'some', 'some', 'x|y')).toBe('xsomey');
  });

  it('from the view leaves the icon behind', () => {
    const { editor } = open('');
    const markdown = 'above\n\n> [!TIP]\n> one\n\nbelow';
    editor.view.pasteHTML(renderView(markdown, all), new Event('paste'));
    expect(editor.markdown.get()).toBe(markdown);
  });
});
