/** Features that share the little room a phone has. */
const { test, expect } = require('@playwright/test');
const { open } = require('./page');
const { fakeWeb, picture } = require('../features/media/fakeWeb');
const { fakeKeyboard } = require('../features/touchbar/fakeKeyboard');

const LONG = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n\n');

for (const [where, host, value] of [
  ['down from the top of a page', 'page', 'Some words'],
  ['up from the end of a page', 'page', LONG],
  ['up from the end of a sheet', 'sheet', LONG],
  ['up from the end of a dialog', 'dialog', LONG],
]) {
  test(`a menu opening ${where} stops at the bar over the keyboard`, async ({ page }) => {
    const keyboard = await fakeKeyboard(page);
    const {
      focusEnd, panel, expectMarkdown, expectCalm,
    } = await open(page, { features: ['slash', 'touchbar'], value, host });
    const bar = page.getByTestId('md-touchbar');
    await focusEnd();
    await keyboard.open(Math.round(page.viewportSize().height * 0.4));
    await expect(bar).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(panel).toBeVisible();
    await expect.poll(async () => {
      const [menu, toolbar] = [await panel.boundingBox(), await bar.boundingBox()];
      return menu.y >= 0 && menu.y + menu.height <= toolbar.y;
    }).toBe(true);
    await panel.getByRole('option', { name: 'Heading 1' }).tap();
    await page.keyboard.type('Plan');
    await expectMarkdown(`${value}\n\n# Plan`);
    await expectCalm();
  });
}

for (const host of ['page', 'sheet', 'dialog']) {
  test(`a menu shows in a ${host} that an iPhone panned for its keyboard`, async ({ page }) => {
    const keyboard = await fakeKeyboard(page, { ios: true });
    const { focusEnd, panel, expectCalm } = await open(page, { value: LONG, host });
    await focusEnd();
    await keyboard.open(Math.round(page.viewportSize().height * 0.45));
    expect(await page.evaluate(() => window.visualViewport.offsetTop)).toBeGreaterThan(40);
    await page.keyboard.type(' /');
    // Its text box clips it in one kind of coordinates and it is placed in the other.
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('option', { name: 'Heading 1' })).toBeVisible();
    await expectCalm();
  });
}

test('a menu opening up stops below the clock', async ({ page }) => {
  const keyboard = await fakeKeyboard(page);
  const { focusEnd, panel, expectCalm } = await open(page, { value: LONG });
  // What env(safe-area-inset-top) says on a phone; browsers here have none.
  await page.addStyleTag({ content: ':root { --system-top-inset: 59px; }' });
  await focusEnd();
  await keyboard.open(Math.round(page.viewportSize().height * 0.5));
  await page.keyboard.type(' /');
  await expect(panel).toBeVisible();
  await expect.poll(async () => (await panel.boundingBox()).y).toBe(67);
  await expectCalm();
});

/** All features, on a phone whose keyboard is up, with the cursor at the end. */
async function write(page, value = '') {
  await fakeWeb(page);
  const keyboard = await fakeKeyboard(page);
  const editor = await open(page, { value, host: 'sheet' });
  const bar = page.getByTestId('md-touchbar');
  await editor.focusEnd();
  await keyboard.open(300);
  await expect(bar).toBeVisible();
  return {
    ...editor,
    bar,
    button: id => bar.locator(`[data-item="${id}"]`),
    row: name => editor.panel.getByRole('option', { name }),
    /**
     * All of the popup is on the screen, above the bar. A form has the focus
     * itself, which takes the bar away, and is above the keyboard.
     */
    expectInReach: popup => expect.poll(async () => {
      const [box, limit] = [await popup.boundingBox(), await bar.boundingBox()];
      const { width } = page.viewportSize();
      const bottom = limit ? limit.y : await page.evaluate(() => (
        window.visualViewport.offsetTop + window.visualViewport.height));
      return !!box && box.y >= 0 && box.y + box.height <= bottom && box.x >= 0 && box.x + box.width <= width;
    }).toBe(true),
  };
}

test('a whole note with the bar and the keyboard alone, and back again', async ({ page }) => {
  const {
    button, row, panel, expectMarkdown, expectCalm,
  } = await write(page);
  const { keyboard } = page;
  await button('turnInto').tap();
  await button('heading1').tap();
  await keyboard.type('Trip');
  await keyboard.press('Enter');
  await keyboard.type('Pack ');
  await button('bold').tap();
  await keyboard.type('light');
  await button('bold').tap();
  await keyboard.press('Enter');
  await button('todo').tap();
  await keyboard.type('shoes');
  await keyboard.press('Enter');
  await button('indent').tap();
  await keyboard.type('laces');
  await keyboard.press('Enter');
  await button('outdent').tap();
  await keyboard.type('coat');
  await keyboard.press('Enter');
  await keyboard.press('Enter');
  await button('add').tap();
  await row('Table').tap();
  await keyboard.type('Day');
  await expectMarkdown([
    '# Trip', 'Pack **light**', '- [ ] shoes\n  - [ ] laces\n- [ ] coat',
    '| Day |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |',
  ].join('\n\n'));
  await expect(panel).toHaveCount(0);

  await expect.poll(async () => {
    if (await button('undo').getAttribute('aria-disabled') !== 'true') await button('undo').tap();
    return page.evaluate(() => window.harness.markdown);
  }, { intervals: [50] }).toBe('');
  await expectCalm();
});

test('in a table the bar offers what a cell can hold', async ({ page }) => {
  const TABLE = '| a | b |\n| --- | --- |\n| c | d |';
  const {
    text, button, panel, expectInReach, expectMarkdown, expectCalm,
  } = await write(page, `${TABLE}\n\nend`);
  await text.getByRole('cell', { name: 'd' }).tap();
  for (const id of ['add', 'turnInto', 'todo', 'bulletList', 'image']) {
    await expect(button(id)).toHaveAttribute('aria-disabled', 'true');
  }
  await page.keyboard.press('End');
  await button('bold').tap();
  await page.keyboard.type('ay');
  await expectMarkdown(`${TABLE.replace('d |', 'd**ay** |')}\n\nend`);

  await page.getByRole('button', { name: /row options/i }).tap();
  await expectInReach(panel);
  await panel.getByRole('option', { name: 'Insert below' }).tap();
  await page.keyboard.type('new');
  await expect(text.getByRole('cell', { name: 'new' })).toBeVisible();
  await expect(page.getByTestId('md-touchbar')).toBeVisible();
  await expectCalm();
});

test('a selected picture has its own bar over the other one', async ({ page }) => {
  const {
    text, bar, button, expectInReach, expectMarkdown, expectCalm,
  } = await write(page, `![Bay|200](${picture(400, 200)})\n\nend`);
  await text.locator('.rn-md-image').tap();
  await expectInReach(page.getByTestId('media-bar'));
  await expect(bar).toBeVisible();
  await page.getByTestId('media-bar').getByRole('button', { name: 'Delete' }).tap();
  // The line it was on stays, for something else.
  await expectMarkdown('\n\nend');
  await button('undo').tap();
  await expectMarkdown(`![Bay|200](${picture(400, 200)})\n\nend`);
  await expectCalm();
});

test('a tick while writing keeps the bar and the line being written', async ({ page }) => {
  const {
    text, bar, button, select, expectMarkdown, expectCalm,
  } = await write(page, '- [ ] one\n- [ ] two');
  await select('two', { cursor: true });
  await text.getByRole('checkbox', { name: 'one' }).tap();
  await expect(bar).toBeVisible();
  await expect(button('todo')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('!');
  await expectMarkdown('- [x] one\n- [ ] two!');
  await expectCalm();
});

const FILLED = `${LONG}\n\n> [!TIP]\n> advice\n\n\`\`\`js\nconst x = 1;\n\`\`\`\n\nend`;

Object.entries({
  'the block menu': { event: 'openBlocks' },
  'the emoji menu': { event: 'openEmoji' },
  'the link form': { event: 'openLink' },
  'the picture form': { event: 'openImage' },
  'the kinds of callout': { button: /callout|note|tip/i },
}).forEach(([name, { event, button }]) => {
  test(`${name} is in reach at the end of a long note`, async ({ page }) => {
    const {
      text, panel, expectInReach, expectCalm,
    } = await write(page, FILLED);
    if (event) await page.evaluate(id => window.harness.editor.emit(id), event);
    else await text.getByRole('button', { name: button }).tap();
    await expect(panel).toHaveCount(1);
    await expectInReach(panel);
    await expectCalm();
  });
});
