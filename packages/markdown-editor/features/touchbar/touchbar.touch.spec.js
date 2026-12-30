/**
 * The bar above the on-screen keyboard. Playwright has no keyboard to show, so
 * fakeKeyboard.js shrinks `visualViewport` the way one does.
 */
const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');
const { fakeKeyboard } = require('./fakeKeyboard');

const KEYBOARD = 300;
const LONG = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n\n');

async function start(page, { features = ['touchbar'], ios, ...options } = {}) {
  const keyboard = await fakeKeyboard(page, { ios });
  const editor = await open(page, { features, ...options });
  const bar = page.getByTestId('md-touchbar');
  const where = () => page.evaluate(() => {
    const { editor: { state, view } } = window.harness;
    const box = document.querySelector('.rn-md-touchbar').getBoundingClientRect();
    const caret = view.coordsAtPos(state.selection.head, 1);
    return {
      bar: { top: Math.round(box.top), bottom: Math.round(box.bottom), width: Math.round(box.width) },
      caret: { top: caret.top, bottom: caret.bottom },
      visible: window.fakeKeyboard.visible(),
    };
  });
  return {
    ...editor,
    keyboard,
    bar,
    button: id => bar.locator(`[data-item="${id}"]`),
    where,

    /** Focuses the end of the text, as a tap there does, and the keyboard comes up. */
    async write(height = KEYBOARD) {
      await editor.focusEnd();
      await keyboard.open(height);
      await expect(bar).toBeVisible();
    },

    /** The bar is as wide as the screen and right on top of the keyboard. */
    expectOnKeyboard: () => expect.poll(async () => {
      const { bar: box, visible } = await where();
      return { bottom: box.bottom - visible.bottom, width: box.width - visible.width };
    }).toEqual({ bottom: 0, width: 0 }),

    /** The line being typed can be read: on the screen, and above the bar. */
    expectCaretVisible: () => expect.poll(async () => {
      const { bar: box, caret, visible } = await where();
      return { above: caret.bottom <= box.top, below: caret.top >= visible.top };
    }).toEqual({ above: true, below: true }),
  };
}

test.describe('where the bar is', () => {
  test('sits on the keyboard, follows the viewport, and leaves with the keyboard', async ({ page }) => {
    const {
      bar, keyboard, write, expectOnKeyboard, text, expectCalm,
    } = await start(page, { value: 'Some words' });
    await expect(bar).toBeHidden();
    await write();
    await expectOnKeyboard();
    await keyboard.pan(120);
    await expectOnKeyboard();
    // Another keyboard, such as the one with emoji, is taller.
    await keyboard.open(KEYBOARD + 60);
    await expectOnKeyboard();
    await keyboard.close();
    await expect(bar).toBeHidden();
    await expect(text).toBeFocused();
    await keyboard.open(KEYBOARD);
    await expect(bar).toBeVisible();
    await expectOnKeyboard();
    await expectCalm();
  });

  test('sits at the bottom of a web view that shrinks with the keyboard', async ({ page }) => {
    const {
      bar, focusEnd, expectOnKeyboard, expectCaretVisible, expectCalm,
    } = await start(page, { value: LONG });
    const full = page.viewportSize();
    await focusEnd();
    await page.setViewportSize({ width: full.width, height: full.height - KEYBOARD });
    await expect(bar).toBeVisible();
    await expectOnKeyboard();
    await expectCaretVisible();
    await page.setViewportSize(full);
    await expect(bar).toBeHidden();
    await expectCalm();
  });

  test('stays in place when the phone is turned', async ({ page }) => {
    const {
      bar, keyboard, write, expectOnKeyboard, expectCaretVisible, expectCalm,
    } = await start(page, { value: LONG });
    const { width, height } = page.viewportSize();
    await write();
    await page.setViewportSize({ width: height, height: width });
    await keyboard.open(160);
    await expect(bar).toBeVisible();
    await expectOnKeyboard();
    await expectCaretVisible();
    await page.setViewportSize({ width, height });
    await keyboard.open(KEYBOARD);
    await expectOnKeyboard();
    await expectCaretVisible();
    await keyboard.close();
    await expect(bar).toBeHidden();
    await expectCalm();
  });

  test('is at the bottom of the window with a real keyboard', async ({ page }) => {
    const {
      bar, focusEnd, expectOnKeyboard, expectCaretVisible, text, expectCalm,
    } = await start(page, { value: LONG });
    await focusEnd();
    await expect(bar).toBeVisible();
    await expectOnKeyboard();
    await expectCaretVisible();
    await text.evaluate(element => element.blur());
    await expect(bar).toBeHidden();
    await expectCalm();
  });

  test('comes back for typing after the keyboard was put away', async ({ page }) => {
    const {
      bar, keyboard, write, expectCaretVisible, expectCalm,
    } = await start(page, { value: 'Some words' });
    await write();
    await keyboard.close();
    await expect(bar).toBeHidden();
    await page.keyboard.type('!');
    await expect(bar).toBeVisible();
    await expectCaretVisible();
    await expectCalm();
  });

  test('says how much space it takes, and none when it is gone', async ({ page }) => {
    const {
      bar, button, write, expectCalm,
    } = await start(page, { value: 'Some words' });
    const published = () => page.evaluate(() => [
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rn-md-touchbar-height')) || 0,
      window.harness.editor.storage.touchbar.height,
    ]);
    const measured = async () => {
      const { height } = await bar.boundingBox();
      return [height, height];
    };
    expect(await published()).toEqual([0, 0]);
    await write();
    await expect.poll(published).toEqual(await measured());
    const [oneRow] = await published();
    expect(oneRow).toBeGreaterThanOrEqual(40);
    await button('turnInto').tap();
    await expect.poll(async () => (await published())[0]).toBeGreaterThan(oneRow + 40);
    expect(await published()).toEqual(await measured());
    await button('close').tap();
    await expect.poll(published).toEqual([0, 0]);
    await expectCalm();
  });
});

['page', 'sheet', 'dialog'].forEach((host) => {
  test.describe(`in a ${host}`, () => {
    [false, true].forEach(ios => (
      test(`keeps the line being typed above the bar${ios ? ', as an iPhone counts' : ''}`, async ({ page }) => {
        const {
          write, expectOnKeyboard, expectCaretVisible, select, expectCalm,
        } = await start(page, { value: LONG, host, ios });
        await write();
        await expectOnKeyboard();
        await expectCaretVisible();
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press('Enter');
          await expectCaretVisible();
        }
        await page.keyboard.type('The last line');
        await expectCaretVisible();
        // The first lines of a panned page are out of reach of any scrolling.
        await select(ios ? 'Line 12' : 'Line 1', { cursor: true });
        await expectCaretVisible();
        await select('Line 22', { cursor: true });
        await expectCaretVisible();
        await expectCalm();
      })));

    test('makes room under a short text, and takes it back', async ({ page }) => {
      const {
        keyboard, button, write, expectCaretVisible, text, expectCalm,
      } = await start(page, { value: 'A\n\nB\n\nC\n\nD\n\nE\n\nF\n\nG', host });
      const { y } = await text.boundingBox();
      await write();
      await expectCaretVisible();
      await button('close').tap();
      await keyboard.close();
      await expect(text).not.toBeFocused();
      await expect.poll(async () => (
        (await page.locator('.rn-md-touchroom').boundingBox()) || { height: 0 }).height).toBe(0);
      if (host !== 'page') await expect.poll(async () => (await text.boundingBox()).y).toBe(y);
      await expectCalm();
    });

    test('formats and turns blocks without losing the focus or the host', async ({ page }) => {
      const {
        bar, button, write, select, text, expectMarkdown, expectOnKeyboard, expectCalm,
      } = await start(page, { value: 'First words\n\nSecond words', host });
      await page.evaluate(() => {
        window.blurs = 0;
        window.harness.editor.on('blur', () => { window.blurs += 1; });
      });
      await write();
      await select('words');
      await button('bold').tap();
      await expectMarkdown('First **words**\n\nSecond words');
      await expect(button('bold')).toHaveAttribute('aria-pressed', 'true');
      await button('italic').tap();
      await expectMarkdown('First ***words***\n\nSecond words');
      await button('turnInto').tap();
      await expect(button('text')).toHaveAttribute('aria-pressed', 'true');
      await expectOnKeyboard();
      await button('heading2').tap();
      await expectMarkdown('## First ***words***\n\nSecond words');
      await expect(button('heading2')).toBeHidden();
      await button('undo').tap();
      await expectMarkdown('First ***words***\n\nSecond words');
      // Between two buttons, and on one that cannot do anything now.
      await page.evaluate(() => { while (window.harness.editor.commands.undo()); });
      await expect(button('undo')).toHaveAttribute('aria-disabled', 'true');
      await button('undo').tap({ force: true });
      await bar.locator('.rn-md-touchbar__row').tap({ position: { x: 2, y: 2 } });
      await expect(text).toBeFocused();
      expect(await page.evaluate(() => window.blurs)).toBe(0);
      expect(await bar.evaluate(element => !!element.closest('[data-no-swipe-dismiss]'))).toBe(true);
      expect(await bar.evaluate(element => element.parentNode.className))
        .toBe(host === 'dialog' ? 'v-dialog__content' : '');
      await button('close').tap();
      await expect(text).not.toBeFocused();
      await expect(bar).toBeHidden();
      await expectCalm();
    });
  });
});

test('keeps the caret visible in the small editor, which scrolls by itself', async ({ page }) => {
  const {
    write, expectOnKeyboard, expectCaretVisible, text, expectCalm,
  } = await start(page, { value: LONG, variant: 'compact' });
  await write();
  await expectOnKeyboard();
  await expectCaretVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('More');
  await expectCaretVisible();
  // Inside its own box as well, not only on the screen.
  const inside = await text.evaluate((element) => {
    const box = element.closest('.markdown-editor__surface').getBoundingClientRect();
    const { editor: { state, view } } = window.harness;
    const caret = view.coordsAtPos(state.selection.head);
    return caret.top >= box.top && caret.bottom <= box.bottom;
  });
  expect(inside).toBe(true);
  await expectCalm();
});

test('leaves someone alone who scrolled up to read, until they type', async ({ page }) => {
  const {
    keyboard, write, where, expectCaretVisible, expectOnKeyboard, expectCalm,
  } = await start(page, { value: LONG });
  await write();
  await expectCaretVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const up = (await where()).caret.top;
  await keyboard.pan(40);
  await expectOnKeyboard();
  await keyboard.open(KEYBOARD - 50);
  await expectOnKeyboard();
  expect((await where()).caret.top).toBe(up);
  await page.keyboard.type('!');
  await expectCaretVisible();
  await expectCalm();
});

test('only shows buttons that something answers', async ({ page }) => {
  const {
    bar, button, write, keyboard, expectCalm,
  } = await start(page, { value: 'Some words', alone: true });
  await write();
  await expect(button('bold')).toBeVisible();
  await expect(button('add')).toHaveCount(0);
  await expect(button('link')).toHaveCount(0);
  await expect(button('image')).toHaveCount(0);
  await page.evaluate(() => {
    window.heard = [];
    ['openBlocks', 'openLink', 'openImage'].forEach(name => (
      window.harness.editor.on(name, () => window.heard.push(name))));
  });
  await keyboard.close();
  await expect(bar).toBeHidden();
  await write();
  await button('add').tap();
  await button('link').tap();
  await button('image').tap();
  expect(await page.evaluate(() => window.heard)).toEqual(['openBlocks', 'openLink', 'openImage']);
  await expectCalm();
});

test('every button can be hit and has a name', async ({ page }) => {
  const { bar, button, write } = await start(page, { value: 'Some words' });
  await write();
  await button('turnInto').tap();
  await expect(button('heading1')).toBeVisible();
  const buttons = await bar.locator('button').evaluateAll(all => all.map((element) => {
    const { width, height } = element.getBoundingClientRect();
    return { name: element.getAttribute('aria-label') || element.textContent.trim(), small: width < 40 || height < 40 };
  }));
  expect(buttons.length).toBeGreaterThan(10);
  buttons.forEach(({ name, small }) => {
    expect(name).not.toBe('');
    expect([name, small]).toEqual([name, false]);
  });
  // The page itself must not scroll sideways because of a wide bar.
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Escape closes the second row and nothing else', async ({ page }) => {
  const {
    bar, button, write, expectCalm,
  } = await start(page, { value: 'Some words', host: 'dialog' });
  await write();
  await button('turnInto').tap();
  await expect(button('heading1')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button('heading1')).toHaveCount(0);
  await expect(bar).toBeVisible();
  await expectCalm();
});

test('swiping the row scrolls it and presses nothing', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be sent a real swipe');
  const {
    bar, write, text, markdown, expectCalm,
  } = await start(page, { value: 'Some words' });
  await write();
  const row = bar.locator('.rn-md-touchbar__row');
  const box = await row.boundingBox();
  // More buttons than fit: a narrow bar, whatever features there are.
  await row.evaluate((element) => { element.style.maxWidth = '200px'; });
  const client = await page.context().newCDPSession(page);
  await client.send('Input.synthesizeScrollGesture', {
    x: box.x + 150, y: box.y + box.height / 2, xDistance: -120, yDistance: 0, gestureSourceType: 'touch',
  });
  await expect.poll(() => row.evaluate(element => element.scrollLeft)).toBeGreaterThan(50);
  await expect(text).toBeFocused();
  await expect(bar.locator('[aria-pressed="true"], [aria-expanded="true"]')).toHaveCount(0);
  expect(await markdown()).toBe('Some words');
  await expectCalm();
});

test('a tap anywhere on the row leaves the keyboard up, however far it is scrolled', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be sent a finger of some size');
  const {
    bar, write, text, expectCalm,
  } = await start(page, { value: 'Some words' });
  await write();
  await page.evaluate(() => {
    window.blurs = 0;
    window.harness.editor.on('blur', () => { window.blurs += 1; });
    // Where the taps go matters here, not what the buttons do.
    document.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
    }, true);
  });
  const row = bar.locator('.rn-md-touchbar__row');
  await row.evaluate((element) => { element.style.maxWidth = '200px'; });
  const box = await row.boundingBox();
  const client = await page.context().newCDPSession(page);
  const end = await row.evaluate(element => element.scrollWidth - element.clientWidth);
  expect(end).toBeGreaterThan(60);
  for (let scrolled = 0; scrolled <= end; scrolled += 4) {
    await row.evaluate((element, left) => { element.scrollLeft = left; }, scrolled);
    for (const x of [1, 6, 11]) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + x, y: box.y + box.height / 2, radiusX: 12, radiusY: 12 }],
      });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  }
  expect(await page.evaluate(() => window.blurs)).toBe(0);
  await expect(text).toBeFocused();
  await expectCalm();
});

test('keeps the space while a field of a popup has the keyboard', async ({ page }) => {
  await page.clock.install();
  const { bar, keyboard, write, expectCalm } = await start(page, { value: LONG });
  const room = () => page.locator('.rn-md-touchroom').evaluate(element => element.offsetHeight);
  await write();
  await page.clock.runFor(100);
  expect(await room()).toBeGreaterThan(0);
  await page.evaluate(() => {
    const panel = document.createElement('div');
    panel.className = 'rn-md-panel';
    panel.style.visibility = 'visible';
    panel.innerHTML = '<input>';
    document.body.appendChild(panel);
    panel.firstChild.focus();
  });
  await expect(bar).toBeHidden();
  await page.clock.runFor(1000);
  expect(await room()).toBeGreaterThan(0);
  await keyboard.close();
  expect(await room()).toBe(0);
  await expectCalm();
});
