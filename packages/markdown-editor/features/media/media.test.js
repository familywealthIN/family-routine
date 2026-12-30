/** Images and embeds: what they read from and write to markdown, and commands. */
import {
  openEditor, readsAs, renderView, rewrite,
} from '../../testing';
import media from './index';
import view from './view';

const features = [media];
const YOUTUBE = '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>';

/** The attributes of every node called `name` in `markdown`. */
function nodesIn(markdown, name) {
  const { editor, destroy } = openEditor(markdown, features);
  const found = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === name) found.push({ ...node.attrs });
  });
  destroy();
  return found;
}

const imageIn = markdown => nodesIn(markdown, 'image')[0];
const embedIn = markdown => nodesIn(markdown, 'embed')[0];

/** The read-only view of `markdown`, as elements. */
function viewOf(markdown) {
  const root = document.createElement('div');
  root.innerHTML = renderView(markdown, [view]);
  return root;
}

describe('images in markdown', () => {
  test.each([
    ['plain', '![A cat](https://example.com/cat.png)'],
    ['no alt', '![](https://example.com/cat.png)'],
    ['a title', '![A cat](https://example.com/cat.png "On the sofa")'],
    ['a title with quotes', '![A cat](https://example.com/cat.png "The \\"big\\" one")'],
    ['a width', '![A cat|300](https://example.com/cat.png)'],
    ['a width and no alt', '![|300](https://example.com/cat.png)'],
    ['in a line of text', 'Before ![A cat](https://example.com/cat.png) after'],
    ['two in a line', '![a](https://example.com/a.png) ![b|40](https://example.com/b.png)'],
    ['in a heading', '## ![A cat](https://example.com/cat.png) Cats'],
    ['in a quote', '> ![A cat](https://example.com/cat.png)'],
    ['as a link', '[![A cat|80](https://example.com/cat.png)](https://example.com)'],
    ['in bold text', '**see ![A cat](https://example.com/cat.png)**'],
    ['brackets in the address', '![x](https://example.com/a_\\(b\\).png)'],
    ['the web of old', '![x](http://example.com/a.png)'],
  ])('keeps %s', (name, markdown) => {
    expect(rewrite(markdown, features)).toBe(markdown);
  });

  test.each([
    ['a number that is not a width', '3|2', null],
    ['a width of its own', 'Wide', 300],
    ['nothing else', '', 120],
    ['brackets', 'a [b] ]c[', null],
    ['stars and underscores', '*not* _bold_ `code`', 200],
    ['a backslash at the end', 'C:\\', null],
    ['a backslash before the width', 'C:\\', 300],
    ['what looks like a width', 'size|300', null],
    ['what looks like a width, twice', 'size|300', 200],
    ['pipes all over', '|a||b|', null],
    ['an address', 'https://example.com/a_b_c', null],
    ['an entity', 'R&amp;D &#124;300', null],
    ['an emoji code', ':smile: :+1:', 90],
  ])('keeps an alt text with %s', (name, alt, width) => {
    const { editor, destroy } = openEditor('', features);
    const image = editor.schema.nodes.image.create({ src: 'https://example.com/a.png', alt, width });
    const paragraph = editor.schema.nodes.paragraph.create(null, [editor.schema.text('x '), image]);
    const markdown = editor.markdown.serialize(editor.schema.nodes.doc.create(null, paragraph));
    destroy();
    expect(imageIn(markdown)).toMatchObject({ alt, width });
    // The view must agree, or the picture has another size there.
    const shown = viewOf(markdown).querySelector('img');
    expect(shown.alt).toBe(alt);
    expect(shown.getAttribute('width')).toBe(width ? String(width) : null);
  });

  test('takes the width from the end of the alt text only', () => {
    expect(imageIn('![a|b|300](https://example.com/a.png)')).toMatchObject({ alt: 'a|b', width: 300 });
    expect(imageIn('![300](https://example.com/a.png)')).toMatchObject({ alt: '300', width: null });
    expect(imageIn('![a|300 px](https://example.com/a.png)')).toMatchObject({ alt: 'a|300 px', width: null });
    expect(imageIn('![a|0300](https://example.com/a.png)')).toMatchObject({ width: null });
    expect(imageIn('![a|99999](https://example.com/a.png)')).toMatchObject({ width: null });
    expect(imageIn('![a\\|300](https://example.com/a.png)')).toMatchObject({ alt: 'a|300', width: null });
    expect(imageIn('![a&#124;300](https://example.com/a.png)')).toMatchObject({ alt: 'a|300', width: null });
  });

  test('leaves an address that is not safe as the text it is', () => {
    ['javascript:alert(1)', 'vbscript:x', 'file:///etc/passwd', 'data:text/html,x'].forEach((address) => {
      const markdown = `![x](${address})`;
      expect(imageIn(markdown)).toBeUndefined();
      expect(viewOf(markdown).querySelector('img')).toBeNull();
      expect(viewOf(markdown).textContent).toContain(address);
      expect(rewrite(markdown, features)).toBe(markdown);
    });
  });

  test('escapes what it prints', () => {
    const shown = viewOf('![a" onerror="x](https://example.com/a.png "<b>\'")').querySelector('img');
    expect(Array.from(shown.attributes).map(({ name }) => name)).toEqual(['src', 'alt', 'title']);
    expect(shown.alt).toBe('a" onerror="x');
    expect(shown.title).toBe("<b>'");
  });
});

describe('embeds in markdown', () => {
  test.each([
    ['on its own', YOUTUBE],
    ['with everything a site adds', '<iframe width="560" height="315" src="https://www.youtube.com/embed/x?si=1&amp;start=3" title="A video" frameborder="0" allow="autoplay" allowfullscreen></iframe>'],
    ['between text', `Before\n\n${YOUTUBE}\n\nAfter`],
    ['in a quote', `> Watch\n>\n> ${YOUTUBE}`],
    ['twice', `${YOUTUBE}\n\n${YOUTUBE}`],
    ['of any site', '<iframe src="https://example.com/a?b=1#c" title="Mine"></iframe>'],
    ['with its size in its style', '<iframe style="width: 600px; height: 400px; border: 0" src="https://example.com/"></iframe>'],
    ['over some lines', '<iframe\n  src="https://player.vimeo.com/video/1"\n  title="x"\n></iframe>'],
    ['over some lines in a quote', '> <iframe\n>   src="https://player.vimeo.com/video/1"\n> ></iframe>'],
  ])('keeps the exact code: %s', (name, markdown) => {
    expect(nodesIn(markdown, 'embed').length).toBeGreaterThan(0);
    expect(rewrite(markdown, features)).toBe(markdown);
  });

  test('reads the address, title and size, and nothing else', () => {
    expect(embedIn('<iframe onload="x()" style="position:fixed" srcdoc="b" src="https://www.youtube.com/embed/x?a=1&amp;b=2" title="A &quot;b&quot;" width="560" height="315"></iframe>'))
      .toMatchObject({
        src: 'https://www.youtube.com/embed/x?a=1&b=2', title: 'A "b"', width: 560, height: 315,
      });
  });

  test('takes one out of the middle of a paragraph', () => {
    expect(readsAs(`See this ${YOUTUBE} and **that**`, features))
      .toBe('doc(paragraph("See this"), embed, paragraph("and ", bold("that")))');
    const root = viewOf(`See this ${YOUTUBE} and **that**`);
    expect(Array.from(root.children).map(({ tagName }) => tagName)).toEqual(['P', 'DIV', 'P']);
    expect(root.lastElementChild.innerHTML).toBe('and <strong>that</strong>');
  });

  test('leaves the rest of such a paragraph as it was when nobody edits it', () => {
    const markdown = `See   this ${YOUTUBE} and __that__\n\nLast`;
    const { editor, destroy } = openEditor(markdown, features);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!');
    expect(editor.markdown.get()).toBe(`${markdown}!`);
    destroy();
  });

  test.each([
    ['a script address', '<iframe src="javascript:alert(1)"></iframe>'],
    ['an address without a lock', '<iframe src="http://example.com/x"></iframe>'],
    ['a page of this computer', '<iframe src="https://localhost/home"></iframe>'],
    ['a page that cannot be shown', '<iframe src="https://www.youtube.com/watch?v=x"></iframe>'],
    ['no address', '<iframe></iframe>'],
    ['a tag with another in it', '<iframe srcdoc="<b>" src="https://www.youtube.com/embed/x"></iframe>'],
    ['other tags', '<script>alert(1)</script>'],
    ['code', `\`${YOUTUBE}\``],
    ['a code block', `\`\`\`\n${YOUTUBE}\n\`\`\``],
    ['an escaped tag', `\\${YOUTUBE}`],
  ])('leaves %s as text', (name, markdown) => {
    expect(embedIn(markdown)).toBeUndefined();
    const root = viewOf(markdown);
    expect(root.querySelector('iframe, script')).toBeNull();
    expect(root.textContent).toContain(markdown.includes('iframe') ? '<iframe' : '<script');
    expect(readsAs(rewrite(markdown, features), features)).toBe(readsAs(markdown, features));
  });

  test('keeps typed embed code as text', () => {
    const { editor, type, destroy } = openEditor('', features);
    type(YOUTUBE);
    const markdown = editor.markdown.get();
    destroy();
    expect(embedIn(markdown)).toBeUndefined();
    expect(viewOf(markdown).textContent.trim()).toBe(YOUTUBE);
  });

  test.each([
    ['above a rule', `${YOUTUBE}\n\n---`, 'doc(embed, horizontalRule)'],
    ['right above dashes', `${YOUTUBE}\n---`, 'doc(embed, horizontalRule)'],
    ['right below text', `Text\n${YOUTUBE}`, 'doc(paragraph("Text"), embed)'],
    ['right above text', `${YOUTUBE}\nText`, 'doc(embed, paragraph("Text"))'],
    ['right after a quote', `> Quote\n${YOUTUBE}`, 'doc(blockquote(paragraph("Quote")), embed)'],
  ])('reads one %s', (name, markdown, expected) => {
    expect(readsAs(markdown, features)).toBe(expected);
    expect(readsAs(rewrite(markdown, features), features)).toBe(expected);
    expect(viewOf(markdown).querySelectorAll('iframe')).toHaveLength(1);
  });

  test('draws a frame of our own', () => {
    const box = viewOf('<iframe src="https://www.youtube.com/embed/x" onload="x()" name="y" sandbox=""></iframe>').firstElementChild;
    expect(box.dataset.testid).toBe('markdown-embed');
    expect(box.hasAttribute('data-no-edit')).toBe(true);
    const frame = box.firstElementChild;
    expect(Array.from(frame.attributes).map(({ name, value }) => [name, value])).toEqual([
      ['sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation allow-popups allow-popups-to-escape-sandbox'],
      ['allow', 'encrypted-media; picture-in-picture; fullscreen; clipboard-write'],
      ['allowfullscreen', ''],
      ['loading', 'lazy'],
      ['referrerpolicy', 'strict-origin-when-cross-origin'],
      ['title', 'www.youtube.com'],
      ['src', 'https://www.youtube.com/embed/x'],
    ]);
  });

  test('keeps the clipboard from sites we do not know', () => {
    const frame = viewOf('<iframe src="https://example.com/"></iframe>').querySelector('iframe');
    expect(frame.getAttribute('allow')).toBe('encrypted-media; picture-in-picture; fullscreen');
  });

  test('gives the box the shape its code asks for', () => {
    const style = attributes => viewOf(`<iframe src="https://open.spotify.com/embed/track/1" ${attributes}></iframe>`)
      .firstElementChild.style;
    expect(style('').cssText).toBe('');
    expect(style('width="400" height="300"').paddingTop).toBe('75%');
    expect(style('width="100%" height="152"').height).toBe('152px');
    expect(style('width="100%" height="152"').paddingTop).toMatch(/^0(px)?$/);
    expect(style('style="width: 400px; height: 300px"').paddingTop).toBe('75%');
    expect(style('style="width:100%;height:500px;max-height:90px"').height).toBe('500px');
  });
});
