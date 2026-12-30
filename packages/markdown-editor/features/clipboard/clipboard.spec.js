const { test, expect } = require('@playwright/test');
const { MOD, open } = require('../../testing/page');

/** On a Mac, Home and End are for the whole document. */
const isMac = process.platform === 'darwin';
const LINE_START = isMac ? 'Meta+ArrowLeft' : 'Home';
const LINE_END = isMac ? 'Meta+ArrowRight' : 'End';

const FEATURES = ['clipboard', 'lists', 'code', 'callout', 'toggle', 'media', 'toolbar', 'slash', 'blocks', 'table'];

const readClipboard = page => page.evaluate(() => navigator.clipboard.readText());

/** A paste or drop with this on it, for browsers that keep theirs to themselves. */
const send = (locator, types, name = 'paste') => locator.evaluate((element, [data, type]) => {
  const transfer = new DataTransfer();
  Object.keys(data).forEach(each => transfer.setData(each, data[each]));
  const options = { bubbles: true, cancelable: true };
  const event = type === 'paste'
    ? new ClipboardEvent(type, { ...options, clipboardData: transfer })
    : new DragEvent(type, { ...options, dataTransfer: transfer });
  // WebKit gives an event it did not make an empty transfer.
  const property = type === 'paste' ? 'clipboardData' : 'dataTransfer';
  if (!event[property] || !event[property].types.length) {
    Object.defineProperty(event, property, { value: transfer });
  }
  element.dispatchEvent(event);
}, [types, name]);

/** A plain field beside the editor, as any other app has. */
async function addField(page) {
  await page.evaluate(() => {
    const field = document.createElement('textarea');
    field.id = 'plain';
    field.style.cssText = 'width: 300px; height: 120px;';
    document.querySelector('.field').parentNode.appendChild(field);
  });
  return page.locator('#plain');
}

test.describe('with the real clipboard', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test at its clipboard');

  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('copies blocks to another place, and back with one undo', async ({ page }) => {
    const {
      text, markdown, expectMarkdown, expectCalm,
    } = await open(page, { features: ['clipboard'], value: '# Title\n\nSome **bold** text\n\nEnd' });
    // Left of the text, which is where a line starts.
    await text.locator('h1').click({ position: { x: 1, y: 15 } });
    await page.keyboard.press(LINE_START);
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press(`Shift+${LINE_END}`);
    await page.keyboard.press(`${MOD}+c`);
    await expect.poll(() => readClipboard(page)).toBe('# Title\n\nSome **bold** text');

    await text.locator('p', { hasText: 'End' }).click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.press('Enter');
    await page.keyboard.press(`${MOD}+v`);
    await page.keyboard.type('!');
    await expectMarkdown('# Title\n\nSome **bold** text\n\nEnd\n\n# Title\n\nSome **bold** text!');
    await page.keyboard.press(`${MOD}+z`);
    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(async () => (await markdown()).trim()).toBe('# Title\n\nSome **bold** text\n\nEnd');
    await expectCalm();
  });

  test('cuts and pastes items in a list', async ({ page }) => {
    const { select, markdown, expectCalm } = await open(page, {
      features: ['clipboard', 'lists'], value: '- One\n- Two\n  - Three\n- Four',
    });
    await select('Two');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press(`Shift+${LINE_END}`);
    await page.keyboard.press(`${MOD}+x`);
    await expect.poll(() => readClipboard(page)).toBe('- Two\n  - Three');
    await select('Four', { cursor: true });
    await page.keyboard.press('Enter');
    await page.keyboard.press(`${MOD}+v`);
    // Cutting leaves an empty item, as deleting does.
    await expect.poll(async () => (await markdown()).replace(/^- *\n/m, '')).toBe('- One\n- Four\n- Two\n  - Three');
    await expectCalm();
  });

  test('is markdown in a plain field, and markdown from there is read', async ({ page }) => {
    const value = '# Title\n\n- One\n  - Two\n- [x] Done\n\n```js\na < b\n```\n\nEnd';
    const { text, expectMarkdown, expectCalm } = await open(page, { features: ['clipboard', 'lists', 'code'], value });
    const field = await addField(page);
    await text.locator('h1').click();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+x`);
    await field.click();
    await page.keyboard.press(`${MOD}+v`);
    await expect(field).toHaveValue(value);

    await field.press(`${MOD}+a`);
    await field.press(`${MOD}+c`);
    await text.click();
    await page.keyboard.press(`${MOD}+v`);
    await expectMarkdown(value);
    await expect(text.locator('h1')).toHaveText('Title');
    await expectCalm();
  });

  test('gives other apps plain HTML', async ({ page }) => {
    const { text, expectCalm } = await open(page, {
      features: ['clipboard', 'lists'], value: '- One\n- **Two**\n\nEnd',
    });
    await page.evaluate(() => {
      const other = document.createElement('div');
      other.id = 'other';
      other.contentEditable = 'true';
      document.querySelector('.field').parentNode.appendChild(other);
    });
    await text.locator('p').last().click();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+c`);
    const other = page.locator('#other');
    await other.click();
    await page.keyboard.press(`${MOD}+v`);
    await expect(other.locator('ul > li')).toHaveText(['One', 'Two']);
    await expect(other.locator('li strong, li b')).toHaveText('Two');
    await expect(other.locator('[class*="rn-"]')).toHaveCount(0);
    await expectCalm();
  });

  test('takes what is copied from the read-only view', async ({ page }) => {
    const value = '## Title\n\n- [x] Done\n- [ ] To do\n\n```js\na < b\n```\n\n> [!TIP]\n> Yes\n\nEnd';
    const { text, view, expectMarkdown } = await open(page, {
      features: ['clipboard', 'lists', 'code', 'callout'], value, view: 1,
    });
    await view.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.execCommand('copy');
    });
    await text.locator('h2').click();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+v`);
    await expectMarkdown(value);
  });

  for (const host of ['sheet', 'dialog']) {
    test(`copies and pastes in a ${host}`, async ({ page }) => {
      const { select, expectMarkdown, expectCalm } = await open(page, {
        features: FEATURES, value: 'One **two**\n\nEnd ', host,
      });
      await select('two');
      await page.keyboard.press(`${MOD}+c`);
      await select('End', { cursor: true });
      await page.keyboard.press('Enter');
      await page.keyboard.press(`${MOD}+v`);
      await expectMarkdown('One **two**\n\nEnd\n\n**two**');
      await expectCalm();
    });
  }
});

test('a paste opens no menu, where typing the same does', async ({ page }) => {
  const { text, panel, focusEnd, expectCalm } = await open(page, { features: ['clipboard', 'slash'], value: 'One' });
  await focusEnd();
  await page.keyboard.press('Enter');
  await send(text, { 'text/plain': '/head' });
  await expect(text.locator('p').nth(1)).toHaveText('/head');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  await expect(panel).toBeVisible();
  await expectCalm();
});

test('with Shift only the text is pasted', async ({ page, browserName }) => {
  const words = '# Two **three**';
  await page.addInitScript((content) => {
    Object.defineProperty(navigator, 'clipboard', { value: { readText: () => Promise.resolve(content) } });
  }, words);
  const { text, focusEnd, expectCalm } = await open(page, { features: FEATURES, value: 'One' });
  await focusEnd();
  await page.keyboard.press('Enter');
  await page.keyboard.down(MOD);
  await page.keyboard.down('Shift');
  await page.keyboard.down('v');
  // Chrome pastes by itself, which a test cannot make it do. Safari has other
  // keys for it, so there the editor asks for the text.
  if (browserName === 'chromium') await send(text, { 'text/plain': words, 'text/html': '<h1>Two</h1>' });
  await page.keyboard.up('v');
  await page.keyboard.up('Shift');
  await page.keyboard.up(MOD);
  await expect(text.locator('p').nth(1)).toHaveText(words);
  await expect(text.locator('h1, strong')).toHaveCount(0);
  await expectCalm();
});

test('text from outside is dropped where it is let go', async ({ page }) => {
  const { text, expectMarkdown, expectCalm } = await open(page, { features: FEATURES, value: 'One\n\nTwo' });
  const drop = await text.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element.querySelectorAll('p')[1]);
    const { right, top, height } = range.getBoundingClientRect();
    const transfer = new DataTransfer();
    transfer.setData('text/plain', ' and **three**');
    const event = new DragEvent('drop', {
      bubbles: true, cancelable: true, clientX: right, clientY: top + (height / 2), dataTransfer: transfer,
    });
    if (!event.dataTransfer) Object.defineProperty(event, 'dataTransfer', { value: transfer });
    element.querySelectorAll('p')[1].dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(drop).toBe(true);
  await expectMarkdown('One\n\nTwo and **three**');
  await expect(text).toBeFocused();
  await page.keyboard.type('!');
  await expectMarkdown('One\n\nTwo and **three!**');
  await expectCalm();
});

test('text is dragged from one line to another', async ({ page }) => {
  const {
    text, select, expectMarkdown, expectCalm,
  } = await open(page, { features: ['clipboard'], value: 'One **two**\n\nThree' });
  await select('two');
  const from = await text.locator('strong').boundingBox();
  const to = await text.locator('p').nth(1).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { right, top, height } = range.getBoundingClientRect();
    return { x: right, y: top + (height / 2) };
  });
  await page.mouse.move(from.x + (from.width / 2), from.y + (from.height / 2));
  await page.mouse.down();
  // Part of the gesture: a Mac selects instead of dragging without a short hold.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 250)));
  await page.mouse.move(to.x - 20, to.y, { steps: 5 });
  await page.mouse.move(to.x + 2, to.y, { steps: 5 });
  await page.mouse.up();
  await expectMarkdown('One\n\nThree**two**');
  await expectCalm();
});

test('a paste from Google Docs is only what it says', async ({ page }) => {
  const { text, expectMarkdown, expectCalm } = await open(page, { features: FEATURES, value: '' });
  await text.click();
  const line = (words, style = '') => '<p dir="ltr" style="line-height:1.38;margin-top:0pt;">'
    + `<span style="font-size:11pt;font-family:Arial;color:#ff0000;font-weight:400;${style}">${words}</span></p>`;
  await send(text, {
    'text/plain': 'Plan\nBread\nEnd',
    'text/html': `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1">${line('Plan', 'font-weight:700')}`
      + `<br><ul><li dir="ltr" style="list-style-type:disc;" aria-level="1">${line('Bread')}</li></ul><br>${line('End')}</b>`,
  });
  await expectMarkdown('**Plan**\n\n- Bread\n\nEnd');
  await expect(text.locator('[style*="color"], [style*="font"]')).toHaveCount(0);
  await expectCalm();
});

test('the caret is in sight after a long paste, which takes a moment', async ({ page }) => {
  const { text, focusEnd, expectCalm } = await open(page, { features: FEATURES, value: 'Start\n\n' });
  await focusEnd();
  await page.keyboard.press('Enter');
  const part = '## Title\n\nSome **bold** text with [a link](https://a.com) in it.\n\n- One\n- Two\n\n';
  const took = await text.evaluate((element, markdown) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', markdown);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData || !event.clipboardData.types.length) {
      Object.defineProperty(event, 'clipboardData', { value: transfer });
    }
    const before = performance.now();
    element.dispatchEvent(event);
    return performance.now() - before;
  }, `${part.repeat(1200)}Last`);
  test.info().annotations.push({ type: 'took', description: `${Math.round(took)} ms` });
  await expect(text.locator('h2')).toHaveCount(1200);
  await expect(text.locator('p', { hasText: /^Last$/ })).toBeInViewport();
  // Two or three seconds on its own; the room is for a machine that runs other tests beside it.
  expect(took).toBeLessThan(15000);
  await expectCalm();
});
