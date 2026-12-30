const { test, expect } = require('@playwright/test');
const { open: openPage, typography } = require('../../testing/page');
const { fakeWeb, picture, MISSING } = require('./fakeWeb');

const PHOTO = picture(1200, 800);
const SMALL = picture(200, 100, 'small');
const VIDEO = 'https://www.youtube.com/embed/dQw4w9WgXcQ';
const FRAME = `<iframe src="${VIDEO}"></iframe>`;

const open = async (page, options) => {
  const asked = await fakeWeb(page);
  const editor = await openPage(page, { features: ['media'], ...options });
  const bar = page.getByTestId('media-bar');
  const card = page.getByTestId('media-card');
  return {
    ...editor,
    asked,
    bar,
    card,
    notice: page.getByTestId('media-notice'),
    offer: page.getByTestId('embed-offer'),
    field: card.getByRole('textbox'),
    image: editor.text.locator('.rn-md-image'),
    embed: editor.text.locator('.rn-md-embed'),
    button: name => bar.getByRole('button', { name }),
    /** Asks for a card, the way a menu does. */
    ask: event => page.evaluate(name => window.harness.editor.emit(name), event),
    undo: () => page.evaluate(() => window.harness.editor.commands.undo()),
  };
};

/** Makes the host one that uploads; `finish(address)` or `finish(null, reason)`. */
async function allowUploads(page) {
  await page.evaluate(() => {
    const { context } = document.querySelector('.markdown-editor').__vue__;
    window.uploads = [];
    context.canUploadImage = () => true;
    context.uploadImage = file => new Promise((resolve, reject) => {
      window.uploads.push({ name: file.name, resolve, reject });
    });
  });
  return async (address, reason) => {
    await expect.poll(() => page.evaluate(() => window.uploads.length)).toBeGreaterThan(0);
    await page.evaluate(([src, why]) => {
      const { resolve, reject } = window.uploads.shift();
      if (src) resolve(src);
      else reject(new Error(why));
    }, [address, reason]);
  };
}

/** Pastes at the cursor, or drops at `at`. */
const give = (page, { text = '', html = '', files = [] }, at = null) => page.evaluate(([data, point]) => {
  const transfer = new DataTransfer();
  if (data.text) transfer.setData('text/plain', data.text);
  if (data.html) transfer.setData('text/html', data.html);
  data.files.forEach(name => transfer.items.add(new File(['x'], name, { type: 'image/png' })));
  const options = { bubbles: true, cancelable: true };
  const event = point
    ? new DragEvent('drop', { ...options, dataTransfer: transfer, clientX: point.x, clientY: point.y })
    : new ClipboardEvent('paste', { ...options, clipboardData: transfer });
  const target = point ? document.elementFromPoint(point.x, point.y) : window.harness.editor.view.dom;
  target.dispatchEvent(event);
  return event.defaultPrevented;
}, [{ text, html, files }, at]);

const width = locator => locator.evaluate(element => element.getBoundingClientRect().width);

/** How much width the text has, which is what pictures are measured by. */
const textWidth = text => text.evaluate((element) => {
  const style = getComputedStyle(element);
  return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
});

test.describe('looks the same in view and editor', () => {
  const VALUE = [
    '## Trip',
    `Words before ![icon|40](${SMALL}) and after.`,
    `![Bay](${PHOTO})`,
    `![Bay|300](${PHOTO})`,
    `> ![Bay|120](${PHOTO})\n>\n> ${FRAME}`,
    `![A map](${MISSING})`,
    `Two in a line ![a|50](${PHOTO}) ![b|50](${PHOTO})`,
    `Before ${FRAME} behind`,
    '<iframe src="https://open.spotify.com/embed/track/1" width="100%" height="152"></iframe>',
    '<iframe src="https://www.loom.com/embed/1" width="400" height="300"></iframe>',
    'The end.',
  ].join('\n\n');

  test('position, size and type', async ({ page }) => {
    const { text, view, expectCalm } = await open(page, { value: VALUE, view: 1 });
    const places = root => root.evaluate((element) => {
      const top = element.querySelector('h2').getBoundingClientRect();
      const all = element.querySelectorAll('h2, p, blockquote, .rn-md-image, .rn-md-image > img, .rn-md-embed');
      return Array.from(all).filter(node => node.checkVisibility()).map((node) => {
        const box = node.getBoundingClientRect();
        return `${node.tagName} ${[box.left - top.left, box.top - top.top, box.width, box.height].map(Math.round)}`;
      });
    });
    await expect(text.locator('.rn-md-image--broken')).toBeVisible();
    await expect(view.locator('.rn-md-image--broken')).toBeVisible();
    await expect(async () => {
      const shown = await places(view);
      expect(shown.length).toBeGreaterThan(20);
      expect(await places(text)).toEqual(shown);
    }).toPass();
    const last = root => root.locator('p').filter({ hasText: 'The end.' });
    expect(await typography(last(text))).toEqual(await typography(last(view)));
    await expectCalm();
  });

  test('a picture is never wider than the text, and a width on a narrow page neither', async ({ page }) => {
    await page.setViewportSize({ width: 380, height: 700 });
    const { text, view, image } = await open(page, { value: `![a|900](${PHOTO})`, view: 1 });
    const most = await textWidth(text);
    await expect.poll(() => width(image.locator('img'))).toBeCloseTo(most, 0);
    await expect.poll(() => width(view.locator('img'))).toBeCloseTo(most, 0);
    const { width: w, height: h } = await image.locator('img').boundingBox();
    expect(w / h).toBeCloseTo(1.5, 1);
  });

  test('a picture that is not there says what it was', async ({ page }) => {
    const { text, view } = await open(page, { value: `![A map](${MISSING})\n\n![](${MISSING})`, view: 1 });
    // One root at a time: both show the same.
    await Promise.all([text, view].map(async (root) => {
      const boxes = root.locator('.rn-md-image--broken');
      await expect(boxes).toHaveCount(2);
      await expect(boxes.first()).toContainText('A map');
      await expect(boxes.first()).toContainText('pictures.example/missing.png');
      await expect(boxes.last()).toContainText('did not load');
      await expect(root.locator('img:visible')).toHaveCount(0);
    }));
  });

  test('asks for nothing that is not allowed', async ({ page }) => {
    const { asked, text, expectCalm } = await open(page, {
      value: `<iframe src="http://evil.example/a"></iframe>\n\n![x](javascript:alert(1))\n\n${FRAME}`, view: 1,
    });
    await expect(text).toContainText('evil.example');
    await expect.poll(() => asked.filter(url => url === VIDEO).length).toBe(2);
    expect(asked.filter(url => /evil/.test(url))).toEqual([]);
    await expectCalm();
  });
});

test.describe('a picture', () => {
  test('is selected by a click and gets a bar that Escape sends away', async ({ page }) => {
    const { text, image, bar, expectCalm } = await open(page, { value: `Text\n\n![Bay|300](${PHOTO})\n\nAfter` });
    await expect(bar).toBeHidden();
    await image.click();
    await expect(image).toHaveClass(/ProseMirror-selectednode/);
    await expect(bar).toBeVisible();
    await expect(image).not.toHaveCSS('box-shadow', 'none');
    const [over, under] = [await bar.boundingBox(), await image.boundingBox()];
    expect(over.y + over.height).toBeLessThanOrEqual(under.y);
    await expect(text).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await image.click();
    await expect(bar).toBeVisible();
    await text.getByText('After').click();
    await expect(bar).toBeHidden();
    await image.click();
    await expect(bar).toBeVisible();
    await page.getByRole('button', { name: 'before' }).click();
    await expect(bar).toBeHidden();
    await expect(image).toHaveCSS('box-shadow', 'none');
    await expectCalm();
  });

  test('comes in three sizes', async ({ page }) => {
    const { text, image, button, expectMarkdown, undo } = await open(page, { value: `![Bay](${PHOTO})` });
    const most = await textWidth(text);
    await image.click();
    await expect(button('Full width')).toHaveAttribute('aria-pressed', 'true');
    await button('Half width').click();
    await expectMarkdown(`![Bay|${Math.round(Math.floor(most) / 2)}](${PHOTO})`);
    await expect(button('Half width')).toHaveAttribute('aria-pressed', 'true');
    await expect(button('Full width')).toHaveAttribute('aria-pressed', 'false');
    await button('Small').click();
    await expectMarkdown(`![Bay|${Math.round(Math.floor(most) / 3)}](${PHOTO})`);
    await expect.poll(() => width(image)).toBeCloseTo(most / 3, 0);
    await button('Full width').click();
    await expectMarkdown(`![Bay](${PHOTO})`);
    await undo();
    await expect(button('Small')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a small one can be as wide as the text', async ({ page }) => {
    const { text, image, button, markdown } = await open(page, { value: `![x](${SMALL})` });
    await image.click();
    await expect(button('Full width')).toHaveAttribute('aria-pressed', 'false');
    await button('Full width').click();
    const most = await textWidth(text);
    await expect.poll(() => width(image.locator('img'))).toBeCloseTo(most, 0);
    expect(await markdown()).toBe(`![x|${Math.floor(most)}](${SMALL})`);
  });

  test('takes any width from the handle on its edge, in one step', async ({ page }) => {
    const { image, expectMarkdown, undo, markdown } = await open(page, { value: `![Bay|300](${PHOTO})\n\nText` });
    await image.click();
    const { x, y, width: before, height } = await image.boundingBox();
    const middle = y + height / 2;
    await page.mouse.move(x + before - 6, middle);
    await page.mouse.down();
    await page.mouse.move(x + before - 60, middle, { steps: 4 });
    await page.mouse.move(x + before - 106, middle, { steps: 4 });
    await expect.poll(() => width(image)).toBeCloseTo(200, 0);
    // Nothing is written until the button is up.
    expect(await markdown()).toBe(`![Bay|300](${PHOTO})\n\nText`);
    await page.mouse.up();
    await expectMarkdown(`![Bay|200](${PHOTO})\n\nText`);
    await expect(image).toHaveClass(/ProseMirror-selectednode/);
    await undo();
    await expectMarkdown(`![Bay|300](${PHOTO})\n\nText`);
    await expect.poll(() => width(image)).toBeCloseTo(300, 0);
  });

  test('has no width of its own once it is dragged as wide as the text', async ({ page }) => {
    const { image, expectMarkdown } = await open(page, { value: `![Bay|300](${PHOTO})` });
    const { x, y, width: before, height } = await image.boundingBox();
    // The handle works without selecting first.
    await page.mouse.move(x + before - 6, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + 880, y + height / 2, { steps: 6 });
    await page.mouse.up();
    await expectMarkdown(`![Bay](${PHOTO})`);
  });

  test('takes another address, after a look whether there is a picture', async ({ page }) => {
    const { image, button, card, field, text, bar, expectMarkdown, expectCalm } = await open(page, {
      value: `![Bay|300](${PHOTO} "Title")`,
    });
    await image.click();
    await button('Change address').click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(PHOTO);
    await expect(bar).toBeHidden();
    await expect(image).not.toHaveCSS('box-shadow', 'none');
    await field.fill('my bay');
    await page.keyboard.press('Enter');
    await expect(card.getByRole('alert')).toContainText('not look like');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.fill(MISSING);
    await expect(card.getByRole('alert')).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(card.getByRole('alert')).toContainText('Press Enter again');
    await expect(field).toBeFocused();
    await field.fill(SMALL);
    await page.keyboard.press('Enter');
    await expectMarkdown(`![Bay|300](${SMALL} "Title")`);
    await expect(card).toBeHidden();
    await expect(text).toBeFocused();
    await expect(bar).toBeVisible();
    await expectCalm();
  });

  test('takes an address without a picture when asked twice', async ({ page }) => {
    const { image, button, field, card, expectMarkdown } = await open(page, { value: `![Bay](${PHOTO})` });
    await image.click();
    await button('Change address').click();
    await field.fill(MISSING);
    await page.keyboard.press('Enter');
    await expect(card.getByRole('alert')).toContainText('No picture');
    await page.keyboard.press('Enter');
    await expectMarkdown(`![Bay](${MISSING})`);
    await expect(image).toHaveClass(/--broken/);
    // Nothing to make smaller, everything else still works.
    await expect(button('Half width')).toBeHidden();
    await expect(button('Delete')).toBeVisible();
  });

  test('takes an alt text, pipes and all, and Escape leaves it', async ({ page }) => {
    const { image, button, field, card, text, expectMarkdown, markdown } = await open(page, {
      value: `![|300](${PHOTO})`,
    });
    await image.click();
    await button('Add alt text').click();
    await field.fill('Bay | 9');
    await page.keyboard.press('Enter');
    await expectMarkdown(`![Bay | 9|300](${PHOTO})`);
    await button('Edit alt text').click();
    await expect(field).toHaveValue('Bay | 9');
    await field.fill('Other');
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(text).toBeFocused();
    expect(await markdown()).toBe(`![Bay | 9|300](${PHOTO})`);
  });

  test('gives its address and can be deleted', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: text => { window.copied = text; return Promise.resolve(); } },
      });
    });
    const { image, button, bar, text, expectMarkdown, undo } = await open(page, { value: `One ![Bay|80](${PHOTO}) two` });
    await image.click();
    await button('Copy address').click();
    await expect(button('Copied')).toBeVisible();
    expect(await page.evaluate(() => window.copied)).toBe(PHOTO);
    await expect(button('Copy address')).toBeVisible();
    await button('Delete').click();
    await expectMarkdown('One  two');
    await expect(bar).toBeHidden();
    await expect(text).toBeFocused();
    await undo();
    await expectMarkdown(`One ![Bay|80](${PHOTO}) two`);
  });

  test('works with the keyboard alone', async ({ page }) => {
    const { bar, button, select, text, image, expectMarkdown } = await open(page, {
      value: `One ![Bay|80](${PHOTO}) two`,
    });
    await select('One ', { cursor: true });
    await page.keyboard.press('ArrowRight');
    await expect(image).toHaveClass(/ProseMirror-selectednode/);
    await expect(bar).toBeVisible();
    await page.keyboard.press('Alt+F10');
    await expect(button('Change address')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(button('Small')).toBeFocused();
    await page.keyboard.press('End');
    await expect(button('Delete')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(text).toBeFocused();
    await expect(bar).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(bar).toBeHidden();
    await page.keyboard.type('and');
    await expectMarkdown(`One ![Bay|80](${PHOTO})and two`);
    await select('One ', { cursor: true });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expectMarkdown(`One ![Bay|80](${PHOTO})\n\nand two`);
  });

  test('keeps the bar in sight when it is taller than the window', async ({ page }) => {
    const { image, bar } = await open(page, { value: `Top\n\n![Tall](${picture(600, 2400)})\n\nEnd` });
    await expect.poll(() => width(image)).toBeGreaterThan(500);
    await page.mouse.move(450, 400);
    await page.mouse.wheel(0, 900);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
    await page.mouse.click(450, 400);
    await expect(bar).toBeInViewport({ ratio: 1 });
  });

  test('can be dragged to another line, and leaves none behind', async ({ page }) => {
    const { image, text, expectMarkdown, expectCalm, undo } = await open(page, {
      value: `![Bay|80](${PHOTO})\n\nOne\n\nTwo`,
    });
    const from = await image.boundingBox();
    const to = await text.getByText('Two').boundingBox();
    await page.mouse.move(from.x + 30, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 40, { steps: 3 });
    await page.mouse.move(to.x + 1, to.y + to.height / 2, { steps: 5 });
    await page.mouse.up();
    await expectMarkdown(`One\n\n![Bay|80](${PHOTO})Two`);
    await expect(image).toHaveClass(/ProseMirror-selectednode/);
    await undo();
    await expectMarkdown(`![Bay|80](${PHOTO})\n\nOne\n\nTwo`);
    await expectCalm();
  });
});

test.describe('adding a picture', () => {
  test('by its address', async ({ page }) => {
    const { ask, card, field, image, bar, select, expectMarkdown, undo, expectCalm } = await open(page, {
      value: 'One\n\nTwo',
    });
    await select('One', { cursor: true });
    await page.keyboard.press('Enter');
    await ask('openImage');
    await expect(field).toBeFocused();
    await expect(card.getByRole('button', { name: 'Upload' })).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(card.getByRole('alert')).toContainText('first');
    await page.keyboard.type(SMALL.replace('https://', ''));
    await page.keyboard.press('Enter');
    await expectMarkdown(`One\n\n![](${SMALL})\n\nTwo`);
    await expect(image).toHaveClass(/ProseMirror-selectednode/);
    await expect(bar).toBeVisible();
    await page.keyboard.type('Below');
    await expectMarkdown(`One\n\n![](${SMALL})\n\nBelow\n\nTwo`);
    await undo();
    await undo();
    await expectMarkdown('One\n\n\\\n\nTwo'.replace('\\\n\n', ''));
    await expectCalm();
  });

  test('Escape and a press elsewhere change nothing', async ({ page }) => {
    const { ask, card, field, text, focusEnd, markdown } = await open(page, { value: 'One\n\nTwo' });
    await focusEnd();
    await ask('openImage');
    await expect(field).toBeFocused();
    await page.keyboard.type('https://');
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(text).toBeFocused();
    await ask('openImage');
    await expect(field).toHaveValue('');
    await text.getByText('One').click({ position: { x: 3, y: 3 } });
    await expect(card).toBeHidden();
    expect(await markdown()).toBe('One\n\nTwo');
  });

  test('by pasting its address on an empty line', async ({ page }) => {
    const { focusEnd, image, text, expectMarkdown, undo } = await open(page, { value: '' });
    await focusEnd();
    await give(page, { text: SMALL });
    await expect(image.locator('img')).toBeVisible();
    await undo();
    await expectMarkdown(SMALL);
    await expect(text.getByRole('link')).toHaveText(SMALL);
  });

  test('from a file, while the writing goes on', async ({ page }) => {
    const { ask, card, text, image, select, expectMarkdown, expectCalm } = await open(page, { value: 'One\n\nTwo' });
    const finish = await allowUploads(page);
    await select('One', { cursor: true });
    await ask('openImage');
    const chooser = page.waitForEvent('filechooser');
    await card.getByRole('button', { name: 'Upload' }).click();
    await (await chooser).setFiles([{ name: 'bay.png', mimeType: 'image/png', buffer: Buffer.from('x') }]);
    await expect(card).toBeHidden();
    await expect(text.getByRole('status')).toHaveText('Uploading bay.png');
    await expect(text).toBeFocused();
    await page.keyboard.type(' more');
    await finish(SMALL);
    await expect(text.getByRole('status')).toHaveCount(0);
    await expect(image.locator('img')).toBeVisible();
    await expectMarkdown(`One more\n\n![](${SMALL})\n\nTwo`);
    await expectCalm();
  });

  test('says why an upload failed', async ({ page }) => {
    const { text, notice, focusEnd, markdown } = await open(page, { value: 'One' });
    const finish = await allowUploads(page);
    await focusEnd();
    await give(page, { files: ['bay.png'] });
    await finish(null, 'It is larger than 5 MB.');
    await expect(notice).toHaveText('bay.png could not be uploaded. It is larger than 5 MB.');
    await expect(text.getByRole('status')).toHaveCount(0);
    expect(await markdown()).toBe('One');
    await page.keyboard.type('!');
    await expect(notice).toBeHidden();
  });

  test('from a file that is dropped, where it is dropped', async ({ page }) => {
    const { text, expectMarkdown } = await open(page, { value: 'One\n\nTwo\n\nThree' });
    const finish = await allowUploads(page);
    const { x, y, height } = await text.getByText('One').boundingBox();
    expect(await give(page, { files: ['bay.png'] }, { x: x + 5, y: y + height / 2 })).toBe(true);
    await finish(SMALL);
    await expectMarkdown(`One\n\n![](${SMALL})\n\nTwo\n\nThree`);
  });

  test('says how when files are not taken', async ({ page }) => {
    const { notice, focusEnd, text, markdown } = await open(page, { value: 'One' });
    await focusEnd();
    await give(page, { files: ['bay.png'] });
    await expect(notice).toHaveText('Pictures are added by their web address here.');
    await expect(text).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(notice).toBeHidden();
    expect(await markdown()).toBe('One');
  });
});

test.describe('an embed', () => {
  test('is selected by a click, and typing goes on below it', async ({ page }) => {
    const { embed, bar, text, expectMarkdown } = await open(page, { value: `${FRAME}\n\nAfter` });
    // The editor starts with the first thing selected, which nobody asked for.
    await expect(embed).toHaveCSS('box-shadow', 'none');
    await embed.click();
    await expect(embed).toHaveClass(/ProseMirror-selectednode/);
    await expect(bar).toBeVisible();
    await expect(text).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(bar).toBeHidden();
    await page.keyboard.type('Below');
    await expectMarkdown(`${FRAME}\n\nBelow\n\nAfter`);
    await embed.click();
    await page.keyboard.press('Backspace');
    await expectMarkdown('Below\n\nAfter');
  });

  test('is passed with the arrows', async ({ page }) => {
    const { embed, select, expectMarkdown } = await open(page, { value: `One\n\n${FRAME}\n\nTwo` });
    await select('One', { cursor: true });
    await page.keyboard.press('ArrowDown');
    await expect(embed).toHaveClass(/ProseMirror-selectednode/);
    await page.keyboard.press('ArrowDown');
    await expect(embed).not.toHaveClass(/ProseMirror-selectednode/);
    await page.keyboard.press('Home');
    await page.keyboard.type('x');
    await expectMarkdown(`One\n\n${FRAME}\n\nxTwo`);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(embed).toHaveClass(/ProseMirror-selectednode/);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('y');
    await expectMarkdown(`Oney\n\n${FRAME}\n\nxTwo`);
  });

  test('opens its page in a new tab', async ({ page, context }) => {
    const { embed, button } = await open(page, { value: FRAME });
    await embed.click();
    const opened = context.waitForEvent('page');
    await button('Open in a new tab').click();
    expect((await opened).url()).toContain('youtube.com/watch?v=dQw4w9WgXcQ');
  });

  test('takes another address and can be deleted', async ({ page }) => {
    const { embed, button, card, field, expectMarkdown, text } = await open(page, {
      value: '<iframe src="https://www.loom.com/embed/1" onload="x()"></iframe>',
    });
    await embed.click();
    await button('Change address').click();
    await expect(field).toHaveValue('https://www.loom.com/embed/1');
    await field.fill('https://www.youtube.com/@someone');
    await page.keyboard.press('Enter');
    await expect(card.getByRole('alert')).toHaveText('This link cannot be embedded.');
    await field.fill('https://example.com/a');
    await page.keyboard.press('Enter');
    await expectMarkdown('<iframe src="https://example.com/a" height="480"></iframe>');
    await expect(embed.locator('iframe')).toHaveAttribute('src', 'https://example.com/a');
    await embed.click();
    await button('Change address').click();
    await field.fill('https://youtu.be/dQw4w9WgXcQ');
    await page.keyboard.press('Enter');
    await expectMarkdown(FRAME);
    await expect(embed.locator('iframe')).toHaveAttribute('src', VIDEO);
    await button('Delete').click();
    await expectMarkdown('');
    await expect(text).toBeFocused();
  });

  test('is added from a link or a code', async ({ page }) => {
    const { ask, card, field, embed, focusEnd, expectMarkdown, expectCalm } = await open(page, { value: 'Watch:' });
    await focusEnd();
    await ask('openEmbed');
    await expect(field).toBeFocused();
    await expect(card).toContainText('Vimeo');
    await page.keyboard.type('https://youtu.be/dQw4w9WgXcQ');
    await page.keyboard.press('Enter');
    await expectMarkdown(`Watch:\n\n${FRAME}`);
    await expect(embed).toHaveClass(/ProseMirror-selectednode/);
    await ask('openEmbed');
    await field.fill('<iframe width="560" height="315" src="https://www.loom.com/embed/1" onload="x()"></iframe>');
    await page.keyboard.press('Enter');
    await expectMarkdown(`Watch:\n\n${FRAME}\n\n<iframe src="https://www.loom.com/embed/1" width="560" height="315"></iframe>`);
    await expectCalm();
  });
});

test.describe('a pasted link that can be embedded', () => {
  const LINK = 'https://vimeo.com/123';

  test('offers to be, by the link', async ({ page }) => {
    const { offer, text, embed, focusEnd, expectMarkdown, undo } = await open(page, { value: '' });
    await focusEnd();
    await give(page, { text: LINK });
    await expect(text.getByRole('link')).toHaveText(LINK);
    await expect(offer).toBeVisible();
    const [link, panel] = [await text.getByRole('link').boundingBox(), await offer.boundingBox()];
    expect(panel.y).toBeGreaterThanOrEqual(link.y + link.height - 2);
    expect(panel.y - link.y).toBeLessThan(60);
    await offer.getByRole('button', { name: 'Embed' }).click();
    await expect(embed).toHaveCount(1);
    await expectMarkdown('<iframe src="https://player.vimeo.com/video/123"></iframe>');
    await expect(offer).toBeHidden();
    await undo();
    await expectMarkdown(LINK);
  });

  test('keeps out of the way of the writing', async ({ page }) => {
    const { offer, text, focusEnd, expectMarkdown, markdown } = await open(page, { value: '' });
    await focusEnd();
    await give(page, { text: LINK });
    await expect(offer).toBeVisible();
    await expect(text).toBeFocused();
    await page.keyboard.type(' is good');
    await expect(offer).toBeHidden();
    await expectMarkdown(`${LINK} is good`);
    await page.keyboard.press('Enter');
    await give(page, { text: LINK });
    await expect(offer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(offer).toBeHidden();
    await expect(text).toBeFocused();
    expect(await markdown()).toBe(`${LINK} is good\n\n${LINK}`);
  });

  test('can be made one with the keyboard', async ({ page }) => {
    const { offer, focusEnd, embed } = await open(page, { value: '' });
    await focusEnd();
    await give(page, { text: LINK });
    await expect(offer).toBeVisible();
    await page.keyboard.press('Alt+F10');
    await expect(offer.getByRole('button')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(embed).toHaveClass(/ProseMirror-selectednode/);
  });
});

['sheet', 'dialog'].forEach((host) => {
  test(`everything works in a ${host}, which stays open`, async ({ page }) => {
    const { ask, card, field, image, embed, bar, button, offer, text, focusEnd, expectMarkdown, expectCalm } = await open(page, {
      value: 'One', host,
    });
    await focusEnd();
    await ask('openImage');
    await expect(field).toBeFocused();
    await expect(card).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: 'Add image' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(text).toBeFocused();

    await page.keyboard.press('Enter');
    await ask('openImage');
    await expect(field).toBeFocused();
    await page.keyboard.type(SMALL);
    await card.getByRole('button', { name: 'Add image' }).click();
    await expectMarkdown(`One\n\n![](${SMALL})`);
    await expect(bar).toBeInViewport({ ratio: 1 });
    await button('Add alt text').click();
    await expect(field).toBeFocused();
    await page.keyboard.type('Bay');
    await page.keyboard.press('Enter');
    await expectMarkdown(`One\n\n![Bay](${SMALL})`);
    await expect(bar).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(image).toBeVisible();

    await page.keyboard.press('Enter');
    await give(page, { text: 'https://vimeo.com/123' });
    await expect(offer).toBeInViewport({ ratio: 1 });
    await offer.getByRole('button', { name: 'Embed' }).click();
    await expect(embed).toHaveClass(/ProseMirror-selectednode/);
    await expect(bar).toBeInViewport({ ratio: 1 });
    await button('Delete').click();
    await expectMarkdown(`One\n\n![Bay](${SMALL})`);
    await expectCalm();
  });
});

test('works in a list as well', async ({ page }) => {
  const value = `- One ![Bay|80](${PHOTO})\n- ${FRAME}\n- Three`;
  const { text, view, image, embed, markdown, expectMarkdown, expectCalm } = await open(page, {
    features: ['media', 'lists'], value, view: 1,
  });
  await expect(embed).toHaveCount(1);
  await expect(view.locator('.rn-md-embed')).toHaveCount(1);
  await embed.click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('In the item');
  await expect(text.locator('li')).toHaveCount(3);
  await image.click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('New');
  await expect(text.locator('li')).toHaveCount(4);
  await expectMarkdown(`- One ![Bay|80](${PHOTO})\n- New\n- ${FRAME}\n\n  In the item\n- Three`);
  await expect(view.locator('.rn-md-embed')).toHaveCount(1);
  expect(await markdown()).toContain('In the item');
  await expectCalm();
});
