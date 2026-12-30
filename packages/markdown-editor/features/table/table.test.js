import {
  openEditor, readsAs, renderView, rewrite,
} from '../../testing';
import { createViewDialect } from '../../core/markdown/dialect';
import { composeDialect } from '../../core/registry';
import everyFeature, { everyView } from './fixtures/everyFeature';
import table from './index';

const features = [table];
const p = text => (text ? `paragraph("${text}")` : 'paragraph');
const row = (type, cells) => `tableRow(${cells.map(cell => `${type}(${p(cell)})`).join(', ')})`;
const doc = (header, ...body) => `doc(table(${[
  row('tableHeader', header), ...body.map(cells => row('tableCell', cells)),
].join(', ')}))`;

/** Reads, writes afresh and reads again: nothing may change on the way. */
function expectSame(markdown, options = features) {
  const written = rewrite(markdown, options);
  expect(readsAs(written, options)).toBe(readsAs(markdown, options));
  expect(rewrite(written, options)).toBe(written);
  return written;
}

describe('table markdown', () => {
  it('reads the first row as the header', () => {
    expect(readsAs('| a | b |\n|---|---|\n| c | d |', features)).toBe(doc(['a', 'b'], ['c', 'd']));
  });

  it.each([
    ['alignments', '| a | b | c | d |\n| :--- | :---: | ---: | --- |\n| 1 | 2 | 3 | 4 |'],
    ['one cell', '| a |\n| --- |'],
    ['only empty cells', '|  |  |\n| --- | --- |\n|  |  |'],
    ['formatting', '| **a** | [b](https://b.co) |\n| --- | --- |\n| *c* ~~d~~ | ==e== |'],
    ['pipes', '| a \\| b | `x \\| y` |\n| --- | --- |\n| \\| | \\|\\| |'],
    ['line breaks', '| a<br>b | c |\n| --- | --- |\n| <br>d<br><br>e | **f<br>g** |'],
    ['a tag that is text', '| \\<br> | `<br>` |\n| --- | --- |'],
    ['text with other html', '| <b>a</b> | b |\n| --- | --- |'],
    ['a table in a quote', '> | a | b |\n> | --- | --- |\n> | c | d |'],
    ['text around it', 'Above\n\n| a | b |\n| --- | --- |\n| c | d |\n\nBelow'],
    ['two in a row', '| a |\n| --- |\n\n| b |\n| --- |'],
  ])('writes %s as it was', (name, markdown) => {
    expect(rewrite(markdown, features)).toBe(markdown);
    expectSame(markdown);
  });

  it.each([
    ['no outer pipes', 'a | b\n--|--\nc | d', '| a | b |\n| --- | --- |\n| c | d |'],
    ['short and long rows', '| a | b |\n|-|-|\n| c |\n| d | e | f |',
      '| a | b |\n| --- | --- |\n| c |  |\n| d | e |'],
    ['padded cells', '| a   | b |\n|:----|--:|\n| c   | d |', '| a | b |\n| :--- | ---: |\n| c | d |'],
    ['spellings of a break', '| a<BR/>b<br />c |\n|-|', '| a<br>b<br>c |\n| --- |'],
  ])('tidies %s', (name, markdown, expected) => {
    expect(expectSame(markdown)).toBe(expected);
  });

  it('keeps the source of a table nobody edited', () => {
    const source = 'a | b\n--|:-:\nc | d | extra';
    const { editor, destroy } = openEditor(`${source}\n\nText`, features);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!');
    expect(editor.markdown.get()).toBe(`${source}\n\nText!`);
    destroy();
  });

  it.each([
    'a|b', '\\', 'a\\|b', '\\|', 'C:\\', '<br>', '&lt;br>', '\\<br>', '`', '`a|b', '**a|b**',
    '---', ':-:', '# a', '- a', '1. a', '> a', '[x', '![', '&amp;', '  a', 'https://a.co/x|y',
  ])('gets back the typed text %j', (text) => {
    const { editor, destroy } = openEditor('| x | y |\n|-|-|\n| z | w |', features);
    ['tableHeader', 'tableCell'].forEach((type) => {
      let at = 0;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === type) at = pos + 2;
      });
      editor.view.dispatch(editor.state.tr.insertText(text, at, at + 1));
    });
    const markdown = editor.markdown.get();
    const cells = [];
    const reread = openEditor(markdown, features);
    reread.editor.state.doc.descendants((node) => {
      if (node.isTextblock) cells.push(node.textContent);
    });
    expect(cells).toEqual(['x', text.trim(), 'z', text.trim()]);
    reread.destroy();
    destroy();
  });

  it('keeps a backslash before a line break and before a pipe in code', () => {
    const { editor, destroy } = openEditor('', features);
    const { schema } = editor;
    const { nodes: { hardBreak, paragraph } } = schema;
    const cell = (type, ...content) => type.create(null, paragraph.create(null, content));
    const { tableHeader, tableRow } = schema.nodes;
    const node = schema.nodes.table.create(null, [
      tableRow.create(null, [
        cell(tableHeader, schema.text('C:\\'), hardBreak.create(), schema.text('D:\\')),
        cell(tableHeader, schema.text('a\\|b', [schema.marks.code.create()])),
      ]),
    ]);
    const written = editor.markdown.serialize(schema.topNodeType.create(null, node));
    expect(editor.markdown.parse(written).firstChild.toString()).toBe(node.toString());
    destroy();
  });

  it('leaves text that only looks like a table alone', () => {
    expect(readsAs('a | b', features)).toBe('doc(paragraph("a | b"))');
    expect(readsAs('a | b\n| - |', features)).toBe('doc(paragraph("a | b", hardBreak, "| - |"))');
  });
});

describe('table view', () => {
  it('has the box, the header and the alignment', () => {
    const html = renderView('| a | b |\n|-|-:|\n| c<br>d | `<br>` |', features);
    const root = document.createElement('div');
    root.innerHTML = html;
    expect(root.querySelector('.rn-md-table > table > thead th').textContent).toBe('a');
    expect(root.querySelectorAll('td')[0].innerHTML.trim()).toMatch(/^c<br>\s*d$/);
    expect(root.querySelectorAll('td')[1].innerHTML).toBe('<code>&lt;br&gt;</code>');
    expect(root.querySelectorAll('td')[1].style.textAlign).toBe('right');
  });

  it('shows other tags as text', () => {
    const html = renderView('| <b>a</b> <br onclick="x()"> |\n|-|\n\nOutside<br>here', features);
    expect(html).not.toMatch(/<b>|<br /);
    expect(html).toContain('Outside&lt;br&gt;here');
  });
});

it('reads a single line by itself, which has no cell around it', () => {
  const md = createViewDialect(composeDialect(features));
  expect(md.renderInline('a | b')).toBe('a | b');
  expect(md.renderInline('a<br>b')).toBe('a&lt;br&gt;b');
  expect(md.parseInline('a', {})).toHaveLength(1);
});

describe('a picture in a cell', () => {
  const inCell = picture => `| a | b |\n| --- | --- |\n| ${picture} | d |`;
  const attrsOf = (editor) => {
    let found = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'image') found = { pos, attrs: node.attrs };
    });
    return found;
  };

  it.each([
    ['with words and a width', '![alt\\|300](https://x.y/z.png)'],
    ['with a width only', '![\\|300](https://x.y/z.png)'],
    ['between words', 'see ![alt\\|300](https://x.y/z.png) here'],
    ['with a pipe in its words', '![a\\|b\\|300](https://x.y/z.png)'],
    ['without a width', '![alt](https://x.y/z.png)'],
  ])('is written as it was read, %s', (name, picture) => {
    expect(expectSame(inCell(picture), everyFeature)).toBe(inCell(picture));
  });

  it('keeps its width when the cell, and then the width, is changed', () => {
    const { editor, type, destroy } = openEditor(inCell('![alt\\|300](https://x.y/z.png)'), everyFeature);
    const { pos, attrs } = attrsOf(editor);
    editor.commands.setTextSelection(pos + 1);
    type(' x|y');
    expect(editor.markdown.get()).toBe(inCell('![alt\\|300](https://x.y/z.png) x\\|y'));
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...attrs, width: 120 }));
    const saved = editor.markdown.get();
    destroy();
    expect(saved).toBe(inCell('![alt\\|120](https://x.y/z.png) x\\|y'));

    const again = openEditor(saved, everyFeature);
    expect(attrsOf(again.editor).attrs).toMatchObject({ alt: 'alt', width: 120 });
    again.destroy();
    expect(renderView(saved, everyView)).toMatch(/<td>.*<img [^>]*alt="alt" width="120">/);
  });
});
