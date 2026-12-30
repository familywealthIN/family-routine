/* eslint-env jest */
import { BulletList, ListItem } from '@tiptap/extension-list';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import {
  openEditor, readsAs, renderView, rewrite, select,
} from '../../testing';
import { insertBlock, turnInto } from '../../core/blocks';
import toggle from '.';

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
const all = [toggle, list];

let opened = [];
const open = (value, features = all) => {
  opened.push(openEditor(value, features));
  return opened[opened.length - 1];
};
afterEach(() => {
  opened.forEach(({ destroy }) => destroy());
  opened = [];
});

const reads = markdown => readsAs(markdown, all);
/** Without the empty line the core keeps at the end of every document. */
const outline = ({ editor }) => editor.state.doc.toString().replace(/, paragraph\)$/, ')');
const block = ({ editor }) => editor.features.blocks.find(({ id }) => id === 'toggle');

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
function at(markdown, features) {
  const opener = open(markdown.replace('|', '◊'), features);
  const { from } = select(opener.editor, '◊');
  opener.editor.view.dispatch(opener.editor.state.tr.delete(from, from + 1));
  return opener;
}

describe('toggles in markdown', () => {
  it.each([
    ['closed', '> [!toggle]- Title\n> body'],
    ['open', '> [!toggle]+ Title\n> body'],
    ['with nothing inside', '> [!toggle]- Title'],
    ['with no title', '> [!toggle]+\n> body'],
    ['with neither', '> [!toggle]+'],
    ['with marks in the title', '> [!toggle]- **bold** and [link](https://example.com)\n> body'],
    ['with line breaks in the body', '> [!toggle]- Title\n> one\n> two\n>\n> three'],
    ['starting with a list', '> [!toggle]- Title\n>\n> - one\n> - two'],
    ['starting with a heading', '> [!toggle]- Title\n>\n> ## Heading'],
    ['starting with a rule', '> [!toggle]- Title\n>\n> ---'],
    ['starting with a quote', '> [!toggle]- Title\n>\n> > quote'],
    ['starting with code', '> [!toggle]- Title\n>\n> ```\n> code\n>\n> > more\n> ```'],
    ['in a toggle', '> [!toggle]- One\n>\n> > [!toggle]+ Two\n> > body\n>\n> after'],
    ['in a quote', '> quote\n>\n> > [!toggle]- Title\n> > body'],
    ['first in a quote', '> > [!toggle]- Title\n> > body'],
    ['in a list item', '- item\n\n  > [!toggle]- Title\n  > body'],
    ['two in a row', '> [!toggle]- One\n> body\n\n> [!toggle]- Two\n> body'],
    ['with text that looks like a heading below', '> [!toggle]- Title\n>\n> === three'],
  ])('writes one %s the way it reads it', (name, markdown) => {
    expect(rewrite(markdown, all)).toBe(markdown);
  });

  it('reads the title apart from the body', () => {
    expect(reads('> [!toggle]- A *b*\n> body')).toBe(
      'doc(toggle(toggleTitle("A ", italic("b")), paragraph("body")))',
    );
  });

  it('reads the name in any letter case, and keeps the source until it is edited', () => {
    const source = '> [!Toggle]-   Title  \nlazy';
    const { editor } = open(source);
    expect(editor.state.doc.toString()).toBe('doc(toggle(toggleTitle("Title"), paragraph("lazy")))');
    expect(editor.markdown.get()).toBe(source);
  });

  it.each([
    '> [!toggle] Title', '> [!toggle]* Title', '> [!toggle]-Title', '> [!toggled]- Title', '> [toggle]- Title',
  ])('leaves %s a quote', (markdown) => {
    expect(reads(markdown)).toMatch(/^doc\(blockquote\(paragraph\(/);
    expect(rewrite(markdown, all).replace(/\\/g, '')).toBe(markdown);
  });

  it.each([
    '# not a heading', '- not a list', '1. nor this', '> no quote', '[!toggle]- again', '---', '===',
    '- [ ] no', '**plain**', '```', '\\', '+ plus', '[x]: y', '| a | b |', '    indented',
  ])('keeps the title %j as text', (title) => {
    const { editor } = open('> [!toggle]- x\n> body');
    select(editor, 'x');
    editor.view.dispatch(editor.state.tr.insertText(title));
    const again = open(editor.markdown.get());
    expect(again.editor.state.doc.childCount).toBe(1);
    const { firstChild } = again.editor.state.doc;
    expect(firstChild.type.name).toBe('toggle');
    expect(firstChild.firstChild.textContent).toBe(title.trim());
    expect(firstChild.firstChild.firstChild.marks).toEqual([]);
    expect(firstChild.lastChild.textContent).toBe('body');
  });

  it.each([
    '- not a list', '# not a heading', '===', '---', '| a |', '[!toggle]- not one', ': colon', '```',
  ])('keeps the first line %j as text', (line) => {
    const { editor } = open('> [!toggle]- Title\n> body');
    select(editor, 'body');
    editor.view.dispatch(editor.state.tr.insertText(line));
    const again = open(editor.markdown.get());
    expect(outline(again)).toBe(
      `doc(toggle(toggleTitle("Title"), paragraph(${JSON.stringify(line)})))`,
    );
  });

  it('keeps a quote whose text looks like a toggle a quote', () => {
    const { editor } = open('> x');
    select(editor, 'x');
    editor.view.dispatch(editor.state.tr.insertText('[!toggle]- Title'));
    expect(reads(editor.markdown.get())).toBe('doc(blockquote(paragraph("[!toggle]- Title")))');
  });

  it('keeps empty lines inside', () => {
    const { editor } = open('> [!toggle]+ Title\n> one\n>\n>\n>\n> two');
    expect(editor.state.doc.firstChild.childCount).toBe(4);
    expect(rewrite('> [!toggle]+ Title\n> one\n>\n>\n>\n> two', all))
      .toBe('> [!toggle]+ Title\n> one\n>\n>\n>\n> two');
  });
});

describe('toggles in the view', () => {
  it('are <details>, open when the source says so', () => {
    expect(renderView('> [!toggle]- **T**\n> body', all)).toMatch(
      /^<details class="rn-md-toggle">\n<summary[^>]*><span[^>]*><span[^>]*>arrow_right<\/span><\/span><strong>T<\/strong><\/summary>\n<p>body<\/p>\n<\/details>\n$/,
    );
    expect(renderView('> [!toggle]+ T', all)).toMatch(/^<details class="rn-md-toggle" open>/);
  });

  it('say when they are empty', () => {
    expect(renderView('> [!toggle]+ T', all)).toContain('Empty');
    expect(renderView('> [!toggle]+ T\n> body', all)).not.toContain('Empty');
  });

  it('never let the title inject markup', () => {
    expect(renderView('> [!toggle]- <img src=x onerror=alert(1)>', all)).not.toContain('<img');
  });

  describe('when the text is drawn again', () => {
    const root = document.createElement('div');
    const draw = (markdown) => {
      root.innerHTML = renderView(markdown, all);
      return toggle.mount(root);
    };
    const press = (index) => {
      const details = root.querySelectorAll('details')[index];
      details.open = !details.open;
      details.dispatchEvent(new Event('toggle'));
    };
    const state = () => Array.from(root.querySelectorAll('details')).map(({ open: is }) => is);

    it('stay as the reader left them', () => {
      const stop = draw('> [!toggle]- A\n> x\n\n> [!toggle]- A\n> x\n\n> [!toggle]+ B');
      press(1);
      press(2);
      stop();
      draw('new\n\n> [!toggle]- A\n> y\n\n> [!toggle]- A\n> y\n\n> [!toggle]+ B')();
      expect(state()).toEqual([false, true, false]);
    });

    it('follow the source where the reader left them alone', () => {
      draw('> [!toggle]- C')();
      draw('> [!toggle]+ C')();
      expect(state()).toEqual([true]);
    });
  });
});

describe('making a toggle', () => {
  it.each([
    ['>> ', 'doc(toggle(toggleTitle))'],
    ['>> a', 'doc(toggle(toggleTitle("a")))'],
    ['> [!toggle]- a', 'doc(toggle(toggleTitle("a")))'],
  ])('typing %j', (text, doc) => {
    const opener = open('');
    opener.type(text);
    expect(outline(opener)).toBe(doc);
  });

  it('typing the markdown decides whether it is open', () => {
    const opener = open('');
    opener.type('> [!toggle]- a');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- a');
    const other = open('');
    other.type('> [!toggle]+ a');
    expect(other.editor.markdown.get()).toBe('> [!toggle]+ a');
  });

  it('typing before text makes that the title', () => {
    const opener = at('|text');
    opener.type('>> ');
    expect(outline(opener)).toBe('doc(toggle(toggleTitle("text")))');
    expect(cursor(opener)).toBe('|text');
  });

  it('Backspace right after takes the typing back', () => {
    const opener = open('');
    opener.type('>> ');
    opener.press('Backspace');
    expect(outline(opener)).toBe('doc(paragraph(">> "))');
  });

  it('has no place in a title or in a heading', () => {
    const opener = at('> [!toggle]+ |');
    opener.type('>> a');
    expect(outline(opener)).toBe('doc(toggle(toggleTitle(">> a")))');
  });

  it('turns the first selected line into the title and the rest into the body', () => {
    const opener = open('one\ntwo\n\n## three\n\nfour');
    const { editor } = opener;
    selectAcross(editor, 'one', 'three');
    turnInto(editor, block(opener));
    expect(editor.markdown.get()).toBe('> [!toggle]+ one\n> two\n>\n> three\n\nfour');
    expect(editor.state.selection.empty).toBe(false);
    editor.commands.undo();
    expect(editor.markdown.get()).toBe('one\ntwo\n\n## three\n\nfour');
  });

  it('turns list items into a toggle', () => {
    const opener = open('- one\n- two\n- three');
    const { editor } = opener;
    selectAcross(editor, 'one', 'two');
    turnInto(editor, block(opener));
    expect(outline(opener)).toBe(
      'doc(toggle(toggleTitle("one"), paragraph("two")), bulletList(listItem(paragraph("three"))))',
    );
  });

  it('leaves one that is a toggle already as it is', () => {
    const opener = at('> [!toggle]- One|\n> body');
    turnInto(opener.editor, block(opener));
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- One\n> body');
  });

  it('goes back to text with everything that was in it', () => {
    const opener = at('> [!toggle]- One|\n> body\n>\n> - item');
    turnInto(opener.editor, opener.editor.features.blocks.find(({ id }) => id === 'text'));
    expect(outline(opener)).toBe(
      'doc(paragraph("One"), paragraph("body"), bulletList(listItem(paragraph("item"))))',
    );
    expect(cursor(opener)).toBe('One|');
  });

  it('can become a heading, and a line inside only changes itself', () => {
    const heading = ({ editor }) => editor.features.blocks.find(({ id }) => id === 'heading2');
    const title = at('> [!toggle]- One|\n> body');
    turnInto(title.editor, heading(title));
    expect(title.editor.markdown.get()).toBe('## One\n\nbody');
    const inside = at('> [!toggle]+ One\n> body|');
    turnInto(inside.editor, heading(inside));
    expect(inside.editor.markdown.get()).toBe('> [!toggle]+ One\n>\n> ## body');
  });

  it('is inserted below a line with text, and inside another toggle', () => {
    const opener = at('text|');
    insertBlock(opener.editor, block(opener));
    opener.type('a');
    expect(opener.editor.markdown.get()).toBe('text\n\n> [!toggle]+ a');
    const inside = at('> [!toggle]+ One\n> body|');
    insertBlock(inside.editor, block(inside));
    inside.type('Two');
    expect(inside.editor.markdown.get()).toBe('> [!toggle]+ One\n> body\n>\n> > [!toggle]+ Two');
  });

  it('gives way to a block inserted in its empty title', () => {
    const opener = at('> [!toggle]+ |');
    insertBlock(opener.editor, opener.editor.features.blocks.find(({ id }) => id === 'divider'));
    expect(outline(opener)).toMatch(/^doc\(horizontalRule/);
  });
});

describe('Enter in a title', () => {
  it.each([
    ['open: a new first line', '> [!toggle]+ One|\n> body', '> [!toggle]+ One\n>\n> body', '|', 3],
    ['open, in the middle', '> [!toggle]+ On|e\n> body', '> [!toggle]+ On\n> e\n>\n> body', '|e', 3],
    ['open, with nothing inside', '> [!toggle]+ On|e', '> [!toggle]+ On\n> e', '|e', 2],
    ['closed: a new line below', '> [!toggle]- On|e\n> body', '> [!toggle]- On\n> body\n\ne', '|e', 2],
    ['at the start', '> [!toggle]- |One\n> body', '\n\n> [!toggle]- One\n> body', '|One', 2],
  ])('%s', (name, before, after, line) => {
    const opener = at(before);
    opener.press('Enter');
    expect(cursor(opener)).toBe(line);
    if (line !== '|') expect(opener.editor.markdown.get()).toBe(after);
  });

  it('puts an empty line first in an open one', () => {
    const opener = at('> [!toggle]+ One|\n> body');
    opener.press('Enter');
    expect(outline(opener)).toBe(
      'doc(toggle(toggleTitle("One"), paragraph, paragraph("body")))',
    );
    opener.type('x');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]+ One\n> x\n>\n> body');
  });

  it('puts an empty line below a closed one, at the end of the document too', () => {
    const opener = at('> [!toggle]- One|\n> body');
    opener.press('Enter');
    expect(outline(opener)).toBe('doc(toggle(toggleTitle("One"), paragraph("body")), paragraph)');
    opener.editor.commands.undo();
    expect(outline(opener)).toBe('doc(toggle(toggleTitle("One"), paragraph("body")))');
    expect(cursor(opener)).toBe('One|');
  });

  it('in an empty toggle goes back to text', () => {
    const opener = at('> [!toggle]+ |');
    opener.press('Enter');
    expect(outline(opener)).toBe('doc(paragraph)');
  });

  it('keeps an empty title when there is something inside', () => {
    const opener = at('> [!toggle]+ |\n> body');
    opener.press('Enter');
    expect(outline(opener)).toBe('doc(toggle(toggleTitle, paragraph, paragraph("body")))');
  });

  it('replaces what is selected', () => {
    const opener = open('> [!toggle]- One two');
    select(opener.editor, 'e tw');
    opener.press('Enter');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- On\n\no');
  });

  it('goes on in the same formatting', () => {
    const opener = at('> [!toggle]- **One|**');
    opener.press('Enter');
    opener.type('x');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- **One**\n\n**x**');
  });

  it('with Shift does the same, since a title is one line', () => {
    const opener = at('> [!toggle]- On|e');
    opener.press('Enter', { shiftKey: true });
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- On\n\ne');
  });
});

describe('leaving a toggle', () => {
  it('Enter on an empty last line goes below it', () => {
    const opener = at('> [!toggle]+ One\n> body|');
    opener.press('Enter');
    expect(opener.editor.state.doc.firstChild.childCount).toBe(3);
    opener.press('Enter');
    expect(outline(opener)).toBe('doc(toggle(toggleTitle("One"), paragraph("body")), paragraph)');
    expect(opener.editor.state.selection.$from.depth).toBe(1);
  });

  it('Enter on the only line inside does too', () => {
    const opener = at('> [!toggle]+ One|');
    opener.press('Enter');
    opener.press('Enter');
    expect(outline(opener)).toBe('doc(toggle(toggleTitle("One")), paragraph)');
  });

  it('Enter on an empty line between others stays inside', () => {
    const opener = at('> [!toggle]+ One\n> a|\n>\n> b');
    opener.press('Enter');
    opener.press('Enter');
    expect(outline(opener)).toBe(
      'doc(toggle(toggleTitle("One"), paragraph("a"), paragraph, paragraph, paragraph("b")))',
    );
  });
});

describe('Backspace', () => {
  it('at the start of the title leaves the text and what is inside', () => {
    const opener = at('> [!toggle]- |One\n> body\n>\n> - item\n\nafter');
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toBe('One\n\nbody\n\n- item\n\nafter');
    expect(cursor(opener)).toBe('|One');
    opener.editor.commands.undo();
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- One\n> body\n>\n> - item\n\nafter');
  });

  it('at the start of an empty toggle leaves an empty line', () => {
    const opener = at('> [!toggle]+ |');
    opener.press('Backspace');
    expect(outline(opener)).toBe('doc(paragraph)');
  });

  it('at the start of the first line inside joins it to the title', () => {
    const opener = at('> [!toggle]+ One\n> |two\n> three\n>\n> body');
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]+ Onetwo three\n> body');
    expect(cursor(opener)).toBe('One|two three');
  });

  it('below a closed toggle joins the title, not what is hidden', () => {
    const opener = at('> [!toggle]- One\n> body\n\n|two');
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- Onetwo\n> body');
    expect(cursor(opener)).toBe('One|two');
  });

  it('on an empty line below a closed toggle only removes the line', () => {
    const opener = at('> [!toggle]- One\n> body\n\nx|');
    opener.editor.commands.deleteRange({ from: opener.editor.state.selection.from - 1, to: opener.editor.state.selection.from });
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- One\n> body');
    expect(cursor(opener)).toBe('One|');
  });

  it('on a list below a closed toggle takes the item out first', () => {
    const opener = at('> [!toggle]- One\n> body\n\n- |two');
    opener.press('Backspace');
    expect(opener.editor.markdown.get()).toContain('> body');
    expect(opener.editor.state.doc.firstChild.firstChild.textContent).toBe('One');
  });
});

describe('Delete', () => {
  it('at the end of a closed title takes in the line below, not what is hidden', () => {
    const opener = at('> [!toggle]- One|\n> body\n\ntwo');
    opener.press('Delete');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- Onetwo\n> body');
  });

  it('at the end of a closed title does nothing when nothing is below', () => {
    const opener = at('> [!toggle]- One|\n> body');
    opener.press('Delete');
    expect(opener.changes.slice(-1)[0]).toBe('> [!toggle]- One\n> body');
  });

  it('at the end of a closed title selects a rule below', () => {
    const opener = at('> [!toggle]- One|\n> body\n\n---');
    opener.press('Delete');
    expect(opener.editor.state.selection.node.type.name).toBe('horizontalRule');
  });

  it('at the end of an open title takes in the first line inside', () => {
    const opener = at('> [!toggle]+ One|\n> body\n\ntwo');
    opener.press('Delete');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]+ Onebody\n\ntwo');
  });

  it('at the end of a line above a toggle joins the title and keeps the rest', () => {
    const opener = at('zero|\n\n> [!toggle]- One\n> body');
    opener.press('Delete');
    expect(opener.editor.markdown.get()).toBe('zeroOne\n\nbody');
    expect(cursor(opener)).toBe('zero|One');
  });

  it('on an empty line above a toggle removes the line', () => {
    const opener = at('zero\n\n|\n\n> [!toggle]- One\n> body');
    opener.press('Delete');
    expect(opener.editor.markdown.get()).toBe('zero\n\n> [!toggle]- One\n> body');
    expect(cursor(opener)).toBe('|One');
  });
});

describe('opening and closing', () => {
  it('Mod-Enter in the title does it, and saves it', () => {
    const opener = at('> [!toggle]- One|\n> body');
    opener.press('Enter', { ctrlKey: true });
    expect(opener.changes.slice(-1)[0]).toBe('> [!toggle]+ One\n> body');
    opener.press('Enter', { ctrlKey: true });
    expect(opener.changes.slice(-1)[0]).toBe('> [!toggle]- One\n> body');
  });

  it('Mod-Enter anywhere else is left alone', () => {
    const inside = at('> [!toggle]+ One\n> body|');
    const used = [];
    // What a to-do would do with it.
    inside.editor.registerPlugin(new Plugin({
      props: { handleKeyDown: (view, event) => used.push(event.key) > 0 },
    }));
    inside.press('Enter', { ctrlKey: true });
    expect(used).toEqual(['Enter']);
  });

  it('is an undo step of its own', () => {
    const opener = at('> [!toggle]- One|\n> body');
    opener.type('!');
    opener.editor.commands.openToggle(0, true);
    opener.type('?');
    const undo = () => {
      opener.editor.commands.undo();
      return opener.editor.markdown.get();
    };
    expect(opener.editor.markdown.get()).toBe('> [!toggle]+ One!?\n> body');
    expect(undo()).toBe('> [!toggle]+ One!\n> body');
    expect(undo()).toBe('> [!toggle]- One!\n> body');
  });

  it('moves the cursor to the title when what it was in closes', () => {
    const opener = at('> [!toggle]+ One\n> bo|dy');
    opener.editor.commands.openToggle(0, false);
    expect(cursor(opener)).toBe('One|');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- One\n> body');
  });

  it('draws the arrow and says what it does', () => {
    const { editor } = open('> [!toggle]- One');
    const arrow = editor.view.dom.querySelector('.rn-md-toggle__arrow');
    expect(arrow.getAttribute('aria-label')).toBe('Open toggle');
    arrow.click();
    expect(arrow.getAttribute('aria-expanded')).toBe('true');
    expect(arrow.getAttribute('aria-label')).toBe('Close toggle');
    expect(editor.markdown.get()).toBe('> [!toggle]+ One');
  });

  it('an empty open one offers a first line', () => {
    const opener = open('> [!toggle]+ One');
    const empty = opener.editor.view.dom.querySelector('.rn-md-toggle__empty');
    expect(empty.hidden).toBe(false);
    empty.click();
    expect(outline(opener)).toBe('doc(toggle(toggleTitle("One"), paragraph))');
    expect(empty.hidden).toBe(true);
    opener.type('x');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]+ One\n> x');
  });
});

describe('text that is hidden', () => {
  it('opens when something selects it', () => {
    const { editor, changes } = open('> [!toggle]- One\n>\n> > [!toggle]- Two\n> > body\n\nafter');
    select(editor, 'body');
    expect(editor.markdown.get())
      .toBe('> [!toggle]+ One\n>\n> > [!toggle]+ Two\n> > body\n\nafter');
    expect(changes).toHaveLength(1);
    // Nobody asked for it, so there is nothing to undo.
    expect(editor.can().undo()).toBe(false);
  });

  it('stays closed when the selection goes over all of it', () => {
    const { editor, changes } = open('a\n\n> [!toggle]- One\n> body\n\nb');
    editor.commands.selectAll();
    expect(changes).toEqual([]);
  });

  it('opens again before undo goes on in it', () => {
    const opener = open('> [!toggle]+ One\n> body\n\nafter');
    select(opener.editor, 'body', { cursor: true });
    opener.type('!');
    opener.editor.commands.openToggle(0, false);
    opener.editor.commands.undo();
    opener.editor.commands.undo();
    expect(opener.editor.markdown.get()).toBe('> [!toggle]+ One\n> body\n\nafter');
  });

  it('closes again when what was put into it is undone', () => {
    const { editor } = open('> [!toggle]- One\n> body\n\nafter');
    const before = editor.markdown.get();
    const { tr, schema } = editor.state;
    tr.insert(6, schema.nodes.paragraph.create(null, schema.text('new')));
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 7)));
    expect(editor.markdown.get()).toBe('> [!toggle]+ One\n> new\n>\n> body\n\nafter');
    editor.commands.undo();
    expect(editor.markdown.get()).toBe(before);
    editor.commands.redo();
    expect(editor.markdown.get()).toBe('> [!toggle]+ One\n> new\n>\n> body\n\nafter');
  });

  it('is not where the end of the document is', () => {
    const opener = open('> [!toggle]- One\n> body');
    opener.editor.commands.focus('end');
    opener.type('x');
    expect(opener.editor.markdown.get()).toBe('> [!toggle]- One\n> body\n\nx');
  });
});

describe('selections across the edge', () => {
  const cut = (markdown, from, to) => {
    const opener = open(markdown);
    selectAcross(opener.editor, from, to);
    opener.press('Backspace');
    return opener;
  };

  it('from above into the title', () => {
    expect(cut('zero\n\n> [!toggle]- One\n> body', 'ero', 'On').editor.markdown.get())
      .toBe('ze\n\nbody');
  });

  it('from above into the body leaves no empty toggle around the rest', () => {
    const opener = cut('zero\n\n> [!toggle]+ One\n> body\n>\n> more', 'ero', 'bo');
    expect(opener.editor.markdown.get()).toBe('zdy\n\nmore');
    opener.editor.commands.undo();
    expect(opener.editor.markdown.get()).toBe('zero\n\n> [!toggle]+ One\n> body\n>\n> more');
  });

  it('from the title into the body', () => {
    expect(cut('> [!toggle]+ One\n> body\n>\n> more', 'ne', 'bo').editor.markdown.get())
      .toBe('> [!toggle]+ Ody\n> more');
  });

  it('from the body to below', () => {
    expect(cut('> [!toggle]+ One\n> body\n\nafter', 'dy', 'af').editor.markdown.get())
      .toBe('> [!toggle]+ One\n> boter');
  });

  it('from one toggle into another', () => {
    expect(cut('> [!toggle]+ One\n> body\n\n> [!toggle]+ Two\n> last\n>\n> end', 'dy', 'la')
      .editor.markdown.get()).toBe('> [!toggle]+ One\n> bost\n>\n> end');
  });

  it('all of it', () => {
    const opener = open('> [!toggle]- One\n> body');
    opener.editor.commands.selectAll();
    opener.press('Backspace');
    expect(opener.editor.state.doc.textContent).toBe('');
    opener.press('Backspace');
    expect(outline(opener)).toBe('doc(paragraph)');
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

  it('a whole toggle keeps it one, with its state', () => {
    expect(copyInto('above\n\n> [!toggle]- One\n> body\n\nbelow', 'above', 'below', '|'))
      .toBe('above\n\n> [!toggle]- One\n> body\n\nbelow');
  });

  it('from the view brings the toggle without its arrow', () => {
    const { editor } = open('');
    const markdown = 'above\n\n> [!toggle]+ One\n> body\n\n> [!toggle]- Two\n\nbelow';
    editor.view.pasteHTML(renderView(markdown, all), new Event('paste'));
    expect(editor.markdown.get()).toBe(markdown);
  });

  it('words from inside does not take the toggle along', () => {
    expect(copyInto('> [!toggle]+ One\n> some words', 'some', 'some', 'x|y')).toBe('xsomey');
    expect(copyInto('> [!toggle]+ One\n> body', 'One', 'One', 'x|y')).toBe('xOney');
  });
});
