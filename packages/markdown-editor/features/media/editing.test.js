/** What keys, paste, drop and uploads do to images and embeds. */
import { openEditor, select } from '../../testing';
import {
  addMedia, changeSelected, moveLonePicture, removeSelected, selectedMedia,
} from './actions';
import { CARDS } from './cards';
import { acceptOffer, dismissOffer, embedOffer } from './embedOffer';
import media from './index';

const CAT = 'https://example.com/cat.png';
const VIDEO = 'https://www.youtube.com/embed/dQw4w9WgXcQ';
const SHARED = 'https://youtu.be/dQw4w9WgXcQ';
const FRAME = `<iframe src="${VIDEO}"></iframe>`;

let opened = null;

afterEach(() => {
  if (opened) opened.destroy();
  opened = null;
});

/** An editor with the cursor at the end of `cursor`, or at the very end. */
function start(value, { cursor, context } = {}) {
  opened = openEditor(value, [media], { context });
  const { editor } = opened;
  if (cursor) select(editor, cursor, { cursor: true });
  else editor.commands.focus('end');
  const notices = [];
  editor.on('mediaNotice', ({ text }) => notices.push(text));
  return { ...opened, notices, markdown: () => editor.markdown.get() };
}

function selectMedia(editor, name = 'image') {
  let at = null;
  editor.state.doc.descendants((node, pos) => {
    if (at === null && node.type.name === name) at = pos;
  });
  editor.commands.setNodeSelection(at);
  return at;
}

const picture = (name = 'cat.png', type = 'image/png') => new File(['x'], name, { type });

/** Pastes or drops as the browser reports it. Returns whether it was handled. */
function give(editor, { text = '', html = '', files = [] }, type = 'paste') {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const data = {
    files,
    types: files.length ? ['Files'] : ['text/plain'],
    getData: kind => (kind === 'text/html' ? html : (/^text(\/plain)?$/i.test(kind) && text) || ''),
  };
  Object.assign(event, { clipboardData: data, dataTransfer: data, clientX: 0, clientY: 0 });
  editor.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('a selected image', () => {
  test('goes with Backspace and comes back with undo', () => {
    const { editor, press, markdown } = start(`One ![cat](${CAT}) two`);
    selectMedia(editor);
    press('Backspace');
    expect(markdown()).toBe('One  two');
    editor.commands.undo();
    expect(markdown()).toBe(`One ![cat](${CAT}) two`);
  });

  test('makes way for a line after it on Enter', () => {
    const { editor, press, type, markdown } = start(`![cat](${CAT})\n\nNext`);
    selectMedia(editor);
    press('Enter');
    type('After');
    expect(markdown()).toBe(`![cat](${CAT})\n\nAfter\n\nNext`);
  });

  test('splits its line after it on Enter', () => {
    const { editor, press, markdown } = start(`One ![cat](${CAT}) two`);
    selectMedia(editor);
    press('Enter');
    expect(markdown()).toBe(`One ![cat](${CAT})\n\ntwo`);
  });

  test('stays when someone types', () => {
    const { editor, type, markdown } = start(`![cat](${CAT})`);
    selectMedia(editor);
    type('Our cat');
    expect(markdown()).toBe(`![cat](${CAT})\n\nOur cat`);
  });

  test('stays when someone types in the middle of a line', () => {
    const { editor, type, markdown } = start(`One ![cat](${CAT}) two`);
    selectMedia(editor);
    type(' and');
    expect(markdown()).toBe(`One ![cat](${CAT}) and two`);
  });

  test('changes in one undo step and stays selected', () => {
    const { editor, type, markdown } = start(`![cat](${CAT} "Sofa")`);
    type(' x');
    selectMedia(editor);
    changeSelected(editor, { width: 200 });
    changeSelected(editor, { alt: 'my|cat' });
    expect(markdown()).toBe(`![my|cat|200](${CAT} "Sofa") x`);
    expect(selectedMedia(editor.state).node.attrs.alt).toBe('my|cat');
    editor.commands.undo();
    expect(markdown()).toBe(`![cat|200](${CAT} "Sofa") x`);
    editor.commands.undo();
    expect(markdown()).toBe(`![cat](${CAT} "Sofa") x`);
  });

  test('keeps the link and the bold it is in when it changes', () => {
    const { editor, markdown } = start(`[**![cat](${CAT})**](https://example.com)`);
    selectMedia(editor);
    const { marks } = selectedMedia(editor.state).node;
    changeSelected(editor, { alt: 'dog' });
    expect(selectedMedia(editor.state).node.marks).toEqual(marks);
    expect(markdown()).toContain(`![dog](${CAT})`);
    expect(markdown()).toContain('](https://example.com)');
  });
});

describe('a selected embed', () => {
  test.each([
    ['the only block', FRAME, `${FRAME}\n\nHi`],
    ['first', `${FRAME}\n\nText`, `${FRAME}\n\nHi\n\nText`],
    ['last', `Text\n\n${FRAME}`, `Text\n\n${FRAME}\n\nHi`],
    ['above another', `${FRAME}\n\n${FRAME}`, `${FRAME}\n\nHi\n\n${FRAME}`],
    ['in a quote', `> ${FRAME}`, `> ${FRAME}\n>\n> Hi`],
  ])('gives a line after it on Enter: %s', (name, before, after) => {
    const { editor, press, type, markdown } = start(before);
    selectMedia(editor, 'embed');
    press('Enter');
    type('Hi');
    expect(markdown()).toBe(after);
  });

  test('uses the empty line that is always at the end, once', () => {
    const { editor, press } = start(FRAME);
    selectMedia(editor, 'embed');
    press('Enter');
    expect(editor.state.doc.toString()).toBe('doc(embed, paragraph)');
  });

  test('goes with Backspace', () => {
    const { editor, press, markdown } = start(`One\n\n${FRAME}\n\nTwo`);
    selectMedia(editor, 'embed');
    press('Backspace');
    expect(markdown()).toBe('One\n\nTwo');
    editor.commands.undo();
    expect(markdown()).toBe(`One\n\n${FRAME}\n\nTwo`);
  });

  test('stays when someone types', () => {
    const { editor, type, markdown } = start(`${FRAME}\n\nText`);
    selectMedia(editor, 'embed');
    type('Hi');
    expect(markdown()).toBe(`${FRAME}\n\nHi\n\nText`);
  });

  test('is written afresh once it has another address', () => {
    const { editor, markdown } = start('<iframe onload="x()" src="https://www.loom.com/embed/1"></iframe>');
    selectMedia(editor, 'embed');
    const { attributes } = CARDS.changeEmbed.read(SHARED);
    changeSelected(editor, attributes);
    expect(markdown()).toBe(FRAME);
  });

  test.each([
    ['Backspace right after it', `${FRAME}\n\nText`, 'Backspace', 'from'],
    ['Delete right before it', `Text\n\n${FRAME}`, 'Delete', 'to'],
    ['Backspace in a quote', `> ${FRAME}\n>\n> Text`, 'Backspace', 'from'],
  ])('is selected first by %s, then deleted', (name, before, key, edge) => {
    const { editor, press, markdown } = start(before);
    editor.commands.setTextSelection(select(editor, 'Text')[edge]);
    press(key);
    expect(selectedMedia(editor.state).node.type.name).toBe('embed');
    expect(markdown()).toBe(before);
    press(key);
    expect(markdown()).toMatch(/^(> )?Text$/);
  });

  test('is selected when Backspace takes the empty line after it', () => {
    const { editor, press } = start(`${FRAME}\n\nText`);
    selectMedia(editor, 'embed');
    press('Enter');
    press('Backspace');
    expect(selectedMedia(editor.state).node.type.name).toBe('embed');
    expect(editor.state.doc.toString()).toBe('doc(embed, paragraph("Text"))');
  });

  test('deletes from the bar in one undo step', () => {
    const { editor, type, markdown } = start(`One\n\n${FRAME}`, { cursor: 'One' });
    type('!');
    selectMedia(editor, 'embed');
    removeSelected(editor);
    expect(markdown()).toBe('One!');
    editor.commands.undo();
    expect(markdown()).toBe(`One!\n\n${FRAME}`);
  });
});

describe('adding', () => {
  const add = (editor, name) => addMedia(editor, name, name === 'image' ? { src: CAT } : { src: VIDEO });

  test.each([
    ['an image in an empty text', '', 'image', `![](${CAT})`],
    ['an image in a line', 'Text', 'image', `Text![](${CAT})`],
    ['an embed in an empty text', '', 'embed', FRAME],
    ['an embed below a line', 'Text', 'embed', `Text\n\n${FRAME}`],
    ['an embed below a heading', '# Text', 'embed', `# Text\n\n${FRAME}`],
    ['an embed in a quote', '> Text', 'embed', `> Text\n>\n> ${FRAME}`],
    ['an image below code', '```\nText\n```', 'image', `\`\`\`\nText\n\`\`\`\n\n![](${CAT})`],
    ['an embed below code', '```\nText\n```', 'embed', `\`\`\`\nText\n\`\`\`\n\n${FRAME}`],
  ])('puts %s', (name, before, kind, after) => {
    const { editor, markdown } = start(before, { cursor: before && 'Text' });
    add(editor, kind);
    expect(markdown()).toBe(after);
    expect(selectedMedia(editor.state).node.type.name).toBe(kind);
    editor.commands.undo();
    expect(markdown()).toBe(before);
  });

  test('puts one after another, not in its place', () => {
    const { editor, markdown } = start('');
    add(editor, 'embed');
    add(editor, 'embed');
    add(editor, 'image');
    expect(markdown()).toBe(`${FRAME}\n\n${FRAME}\n\n![](${CAT})`);
  });

  test.each([['image', 'openImage'], ['embed', 'openEmbed']])('asks for the address from the menu: %s', async (id, event) => {
    const { editor } = start('Text');
    const asked = jest.fn(() => editor.state.doc.toString());
    editor.on(event, asked);
    const kind = media.blocks.find(block => block.id === id);
    editor.can().chain().command(({ chain }) => kind.command(chain(), editor).run()).run();
    await Promise.resolve();
    expect(asked).not.toHaveBeenCalled();
    kind.command(editor.chain(), editor).run();
    expect(asked).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('the cards', () => {
  test.each([
    ['addImage', '', /first/],
    ['addImage', 'my cat', /not look like/],
    ['addImage', 'data:image/png;base64,AAAA', /web address/],
    ['addImage', 'javascript:alert(1)', /not look like/],
    ['changeEmbed', 'https://www.youtube.com/@someone', /cannot be embedded/],
  ])('%s refuses %j', (card, text, message) => {
    const { attributes, error } = CARDS[card].read(text);
    expect(attributes).toBe(undefined);
    expect(error).toMatch(message);
  });

  test('read an address, an embed and an alt text', () => {
    expect(CARDS.addImage.read('example.com/cat.png')).toEqual({ attributes: { src: CAT }, picture: CAT });
    expect(CARDS.addEmbed.read(FRAME).attributes).toMatchObject({ src: VIDEO, source: null });
    expect(CARDS.addEmbed.read('example.com/a').attributes).toMatchObject({ src: 'https://example.com/a', height: 480 });
    expect(CARDS.describeImage.read('two\n lines')).toEqual({ attributes: { alt: 'two lines' } });
  });
});

describe('pasting', () => {
  test('makes an image of its address on an empty line, and undo a link of it', () => {
    const { editor, markdown } = start('Text');
    editor.commands.splitBlock();
    give(editor, { text: `${CAT}\n` });
    expect(markdown()).toBe(`Text\n\n![](${CAT})`);
    editor.commands.undo();
    expect(markdown()).toBe(`Text\n\n${CAT}`);
    editor.commands.undo();
    expect(markdown()).toBe('Text');
  });

  test('leaves an image address in a line alone', () => {
    const { editor, markdown } = start('See', { cursor: 'See' });
    give(editor, { text: CAT });
    expect(markdown()).toBe(`See${CAT}`);
  });

  test('puts embed code where the cursor is', () => {
    const { editor, markdown } = start('One\n\nTwo', { cursor: 'One' });
    give(editor, { text: `${FRAME}\n${FRAME}`, html: '<p>ignored</p>' });
    expect(markdown()).toBe(`One\n\n${FRAME}\n\n${FRAME}\n\nTwo`);
    editor.commands.undo();
    expect(markdown()).toBe('One\n\nTwo');
  });

  test('takes the embed code of any site', () => {
    const { editor, markdown } = start('');
    give(editor, { text: '<iframe src="https://example.com/a" onload="x()"></iframe>' });
    expect(markdown()).toBe('<iframe src="https://example.com/a"></iframe>');
  });

  test('keeps embed code that shows no page as text', () => {
    const { editor, markdown } = start('');
    give(editor, { text: '<iframe src="javascript:alert(1)"></iframe>' });
    expect(editor.state.doc.textContent).toBe('<iframe src="javascript:alert(1)"></iframe>');
    expect(markdown()).toContain('alert(1)');
  });

  test('keeps embed code in code as text', () => {
    const { editor, markdown } = start('```\nText\n```', { cursor: 'Text' });
    give(editor, { text: FRAME });
    expect(markdown()).toBe(`\`\`\`\nText${FRAME}\n\`\`\``);
  });

  test('reads web pages without their inline pictures and unknown frames', () => {
    const { editor, markdown } = start('');
    give(editor, {
      text: 'Hi',
      html: `<p>Hi <img src="data:image/png;base64,AAAA" alt="no"><img src="${CAT}" alt="yes"></p>
        <iframe src="https://ads.example/"></iframe><iframe src="${VIDEO}" onload="x()"></iframe>`,
    });
    expect(markdown()).toBe(`Hi ![yes](${CAT})\n\n${FRAME}`);
  });
});

describe('the offer to embed', () => {
  function paste(text = SHARED) {
    const all = start('Text');
    all.editor.commands.splitBlock();
    give(all.editor, { text });
    return all;
  }

  test('comes with a pasted link, which stays a link', () => {
    const { editor, markdown } = paste();
    expect(markdown()).toBe(`Text\n\n${SHARED}`);
    const { from, to } = embedOffer(editor.state);
    expect(editor.state.doc.textBetween(from, to)).toBe(SHARED);
    expect(editor.state.doc.rangeHasMark(from, to, editor.schema.marks.link)).toBe(true);
  });

  test('is one undo step away from the link', () => {
    const { editor, markdown } = paste();
    acceptOffer(editor);
    expect(markdown()).toBe(`Text\n\n${FRAME}`);
    expect(selectedMedia(editor.state).node.type.name).toBe('embed');
    expect(embedOffer(editor.state)).toBe(null);
    editor.commands.undo();
    expect(markdown()).toBe(`Text\n\n${SHARED}`);
    editor.commands.undo();
    expect(markdown()).toBe('Text');
  });

  test.each([
    ['typing goes on', ({ type }) => type(' ')],
    ['the cursor leaves', ({ editor }) => editor.commands.setTextSelection(1)],
    ['a new line starts', ({ press }) => press('Enter')],
    ['it is turned down', ({ editor }) => dismissOffer(editor)],
    ['the paste is undone', ({ editor }) => editor.commands.undo()],
  ])('goes when %s', (name, act) => {
    const all = paste();
    expect(embedOffer(all.editor.state)).not.toBe(null);
    act(all);
    expect(embedOffer(all.editor.state)).toBe(null);
  });

  test('does not come for other links, or in a line', () => {
    expect(embedOffer(paste('https://example.com/watch').editor.state)).toBe(null);
    opened.destroy();
    const { editor } = start('See ', { cursor: 'See' });
    give(editor, { text: SHARED });
    expect(embedOffer(editor.state)).toBe(null);
  });
});

describe('picture files', () => {
  /** A host that uploads when told to. */
  function host() {
    const jobs = [];
    return {
      jobs,
      canUploadImage: () => true,
      uploadImage: file => new Promise((resolve, reject) => jobs.push({ file, resolve, reject })),
    };
  }
  const settled = () => new Promise(resolve => setTimeout(resolve));
  const placeholder = editor => editor.view.dom.querySelector('.rn-md-upload');

  test('say how pictures are added when the host cannot take them', () => {
    const { editor, notices, markdown } = start('Text');
    expect(give(editor, { files: [picture()] })).toBe(true);
    expect(notices).toEqual(['Pictures are added by their web address here.']);
    expect(markdown()).toBe('Text');
  });

  test('ask the host each time whether it can take them', () => {
    const context = { canUploadImage: () => false, uploadImage: jest.fn(() => Promise.resolve(CAT)) };
    const { editor } = start('Text', { context });
    context.canUploadImage = () => true;
    give(editor, { files: [picture()] });
    expect(placeholder(editor)).not.toBe(null);
  });

  test('show a placeholder, then the picture, in one undo step', async () => {
    const context = host();
    const { editor, changes, type, markdown } = start('Text', { context });
    give(editor, { files: [picture('holiday.png')] });
    expect(placeholder(editor).textContent).toBe('Uploading holiday.png');
    expect(markdown()).toBe('Text');
    expect(changes).toEqual([]);
    type(' more');
    await settled();
    context.jobs[0].resolve(CAT);
    await settled();
    expect(placeholder(editor)).toBe(null);
    expect(markdown()).toBe(`Text more\n\n![](${CAT})`);
    type('!');
    editor.commands.undo();
    editor.commands.undo();
    expect(markdown()).toBe('Text more');
  });

  test.each([
    ['below the line of the cursor', 'One\n\nTwo', `One\n\n![](${CAT})\n\nTwo`],
    ['in the quote of the cursor', '> One\n\nTwo', `> One\n>\n> ![](${CAT})\n\nTwo`],
    ['below code', '```\nOne\n```\n\nTwo', `\`\`\`\nOne\n\`\`\`\n\n![](${CAT})\n\nTwo`],
  ])('go %s', async (name, before, after) => {
    const context = { canUploadImage: () => true, uploadImage: () => Promise.resolve(CAT) };
    const { editor, markdown } = start(before, { context, cursor: 'One' });
    give(editor, { files: [picture()] });
    await settled();
    expect(markdown()).toBe(after);
  });

  test('keep their order whichever is done first', async () => {
    const context = host();
    const { editor, markdown } = start('Text', { context });
    give(editor, { files: [picture('a.png'), picture('b.png')] });
    expect(placeholder(editor).textContent).toBe('Uploading 2 pictures');
    await settled();
    context.jobs[1].resolve('https://example.com/b.png');
    await settled();
    context.jobs[0].resolve('https://example.com/a.png');
    await settled();
    expect(markdown()).toBe('Text\n\n![](https://example.com/a.png)\n\n![](https://example.com/b.png)');
  });

  test('say what went wrong and leave the text alone', async () => {
    const context = host();
    const { editor, notices, changes } = start('Text', { context });
    give(editor, { files: [picture('big.png')] });
    await settled();
    context.jobs[0].reject(new Error('It is larger than 5 MB.'));
    await settled();
    expect(notices).toEqual(['big.png could not be uploaded. It is larger than 5 MB.']);
    expect(placeholder(editor)).toBe(null);
    expect(changes).toEqual([]);
  });

  test('never put the picture itself in the text', async () => {
    const context = host();
    const { editor, notices, markdown } = start('Text', { context });
    give(editor, { files: [picture()] });
    await settled();
    context.jobs[0].resolve('data:image/png;base64,AAAA');
    await settled();
    expect(markdown()).toBe('Text');
    expect(notices).toEqual(['cat.png could not be uploaded. Try again in a moment.']);
  });

  test('are forgotten when their place is deleted', async () => {
    const context = host();
    const { editor, notices, markdown } = start('One\n\nTwo\n\nThree', { context, cursor: 'Two' });
    give(editor, { files: [picture()] });
    await settled();
    editor.commands.setContent('New');
    context.jobs[0].resolve(CAT);
    await settled();
    expect(markdown()).toBe('New');
    expect(notices).toEqual([]);
  });

  test('do not outlive the editor', async () => {
    const context = host();
    const { editor } = start('Text', { context });
    give(editor, { files: [picture()] });
    await settled();
    editor.destroy();
    context.jobs[0].resolve(CAT);
    await expect(settled()).resolves.toBe(undefined);
  });

  test('give way to the text they are a picture of', () => {
    const { editor, notices, markdown } = start('');
    give(editor, { text: 'cells', html: '<p>cells</p>', files: [picture()] });
    expect(markdown()).toBe('cells');
    expect(notices).toEqual([]);
  });

  test('can be dropped, and the page stays when something else is', () => {
    const { editor, notices } = start('Text', { context: host() });
    editor.view.posAtCoords = () => ({ pos: 1, inside: 0 });
    expect(give(editor, { files: [picture('notes.pdf', 'application/pdf')] }, 'drop')).toBe(true);
    expect(notices).toEqual(['Only pictures can be added here.']);
    expect(give(editor, { files: [picture()] }, 'drop')).toBe(true);
    expect(placeholder(editor)).not.toBe(null);
  });
});

describe('dragging a picture that has a line for itself', () => {
  const PICTURE = `![](${CAT})`;

  /** Drops the picture `offset` after the start of the text `at`. */
  function drag(value, at, offset = 0) {
    const page = start(value);
    const { editor, editor: { state, view } } = page;
    selectMedia(editor);
    let target = null;
    state.doc.descendants((node, pos) => {
      if (node.isText && node.text === at) target = pos + offset;
    });
    return { ...page, used: moveLonePicture(view, editor.state.selection, target) };
  }

  it('takes the line along', () => {
    const { editor, used, markdown } = drag(`One\n\n${PICTURE}\n\nTwo`, 'One', 3);
    expect(used).toBe(true);
    expect(markdown()).toBe(`One${PICTURE}\n\nTwo`);
    expect(selectedMedia(editor.state).node.attrs.src).toBe(CAT);
    editor.commands.undo();
    expect(markdown()).toBe(`One\n\n${PICTURE}\n\nTwo`);
  });

  it('makes a line between two blocks', () => {
    const { markdown } = drag(`${PICTURE}\n\n# One\n\nTwo`, 'Two', -1);
    expect(markdown()).toBe(`# One\n\n${PICTURE}\n\nTwo`);
  });

  it('does not leave an empty quote', () => {
    const { markdown } = drag(`> ${PICTURE}\n\nTwo`, 'Two');
    expect(markdown()).toBe(`${PICTURE}Two`);
  });

  it('leaves one between words to the editor', () => {
    const { used, markdown } = drag(`One ${PICTURE}\n\nTwo`, 'Two');
    expect(used).toBe(false);
    expect(markdown()).toBe(`One ${PICTURE}\n\nTwo`);
  });
});
