const { test, expect } = require('@playwright/test');
const { open: openPage } = require('../../testing/page');
const { fakeWeb, picture } = require('./fakeWeb');

const PHOTO = picture(1200, 800);
const FRAME = '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>';

const open = async (page, options) => {
  await fakeWeb(page);
  const editor = await openPage(page, { features: ['media'], ...options });
  const card = page.getByTestId('media-card');
  return {
    ...editor,
    card,
    field: card.getByRole('textbox'),
    bar: page.getByTestId('media-bar'),
    image: editor.text.locator('.rn-md-image'),
    embed: editor.text.locator('.rn-md-embed'),
  };
};

/** Inside the window, with every button big enough for a finger. */
async function expectReachable(page, panel) {
  await expect(panel).toBeInViewport({ ratio: 1 });
  const boxes = await panel.getByRole('button').evaluateAll(buttons => buttons.map((button) => {
    const { width, height, left, right } = button.getBoundingClientRect();
    return { name: button.getAttribute('aria-label') || button.textContent.trim(), width, height, left, right };
  }));
  expect(boxes.length).toBeGreaterThan(0);
  const { width: most } = page.viewportSize();
  const bad = boxes.filter(({ width, height, left, right }) => width < 40 || height < 40 || left < 0 || right > most);
  expect(bad).toEqual([]);
}

/** Drags with a finger; Playwright has no way to in WebKit, so there a mouse. */
async function drag(page, from, to) {
  if (page.context().browser().browserType().name() !== 'chromium') {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    return;
  }
  const client = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [from]);
  for (let step = 1; step <= 5; step += 1) {
    await send('touchMove', [{
      x: from.x + (to.x - from.x) * step / 5, y: from.y + (to.y - from.y) * step / 5,
    }]);
  }
  await send('touchEnd', []);
}

test('a tap on a picture brings a bar for fingers, and its edge drags', async ({ page }) => {
  const { image, bar, expectMarkdown, expectCalm } = await open(page, { value: `Text\n\n![Bay|280](${PHOTO})\n\nAfter` });
  await image.tap();
  await expect(image).toHaveClass(/ProseMirror-selectednode/);
  await expectReachable(page, bar);
  const { x, y, width, height } = await image.boundingBox();
  // Beside the grip, where a finger may well land.
  const from = { x: x + width - 26, y: y + height / 2 };
  await drag(page, from, { x: from.x - 100, y: from.y + 30 });
  await expectMarkdown(`Text\n\n![Bay|180](${PHOTO})\n\nAfter`);
  await bar.getByRole('button', { name: 'Full width' }).tap();
  await expectMarkdown(`Text\n\n![Bay](${PHOTO})\n\nAfter`);
  await expectCalm();
});

test('the edge of a picture that is not selected scrolls the page', async ({ page }) => {
  const { image } = await open(page, { value: `![Bay](${PHOTO})` });
  await expect(image.locator('.rn-md-image__handle')).toBeHidden();
});

test('a tap selects an embed, and the bar changes it', async ({ page }) => {
  const { embed, bar, card, field, expectMarkdown, expectCalm } = await open(page, { value: `${FRAME}\n\nAfter` });
  await embed.tap();
  await expect(embed).toHaveClass(/ProseMirror-selectednode/);
  await expectReachable(page, bar);
  await bar.getByRole('button', { name: 'Change address' }).tap();
  await expect(field).toBeFocused();
  await expectReachable(page, card);
  await field.fill('https://vimeo.com/123');
  await card.getByRole('button', { name: 'Save' }).tap();
  await expectMarkdown('<iframe src="https://player.vimeo.com/video/123"></iframe>\n\nAfter');
  await expectCalm();
});

['page', 'sheet', 'dialog'].forEach((host) => {
  test(`the card for a new picture fits a phone (${host})`, async ({ page }) => {
    const { card, field, bar, focusEnd, expectMarkdown, expectCalm } = await open(page, { value: 'One', host });
    await focusEnd();
    await page.evaluate(() => {
      document.querySelector('.markdown-editor').__vue__.context.canUploadImage = () => true;
      window.harness.editor.emit('openImage');
    });
    await expect(field).toBeFocused();
    await expectReachable(page, card);
    await expect(card.getByRole('button')).toHaveText([/Upload/, 'Add image']);
    // Below 16px, an iPhone zooms in on the field and stays there.
    expect(await field.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    await field.fill(PHOTO);
    await card.getByRole('button', { name: 'Add image' }).tap();
    await expectMarkdown(`One![](${PHOTO})`);
    await expectReachable(page, bar);
    await expectCalm();
  });
});
