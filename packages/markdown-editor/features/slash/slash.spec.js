const { test, expect } = require('@playwright/test');
const { MOD, open: openPage } = require('../../testing/page');

const open = async (page, options) => {
  const editor = await openPage(page, { features: ['slash'], ...options });
  const row = name => editor.panel.getByRole('option', { name });
  return {
    ...editor,
    row,
    current: editor.panel.locator('[aria-selected="true"] .rn-md-menu__title'),
    titles: editor.panel.locator('.rn-md-menu__title'),
    emit: name => page.evaluate(event => window.harness.editor.emit(event), name),
  };
};

const LONG = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join('\n\n');

/** How far the menu is below the end of `line`; negative when it is above. */
const gapBelow = async (panel, line) => {
  const [menu, text] = [await panel.boundingBox(), await line.boundingBox()];
  return menu.y >= text.y ? menu.y - (text.y + text.height) : menu.y + menu.height - text.y;
};

test.describe('blocks', () => {
  test('typing a slash, a few letters and Enter makes a block, and undo brings the words back', async ({ page }) => {
    const {
      text, panel, titles, expectMarkdown, expectCalm,
    } = await open(page, { alone: true });
    await text.click();
    await page.keyboard.type('/');
    await expect(titles).toHaveText(['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote', 'Divider']);
    await expect(panel.locator('.rn-md-menu__group')).toHaveText(['Basic blocks']);
    await page.keyboard.type('head');
    await expect(titles).toHaveText(['Heading 1', 'Heading 2', 'Heading 3']);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    await expect(text).toBeFocused();
    await page.keyboard.type('Plan');
    await expectMarkdown('## Plan');
    await page.keyboard.press(`${MOD}+z`);
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('/head');
    await expect(panel).toHaveCount(0);
    await expectCalm();
  });

  test('Up, Down, Home, End and Tab choose', async ({ page }) => {
    const {
      focusEnd, current, panel, text, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one', alone: true });
    await focusEnd();
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(current).toHaveText('Text');
    for (const [key, title] of [
      ['ArrowDown', 'Heading 1'], ['End', 'Divider'], ['ArrowDown', 'Text'], ['ArrowUp', 'Divider'],
      ['Home', 'Text'], ['End', 'Divider'], ['ArrowUp', 'Quote'],
    ]) {
      await page.keyboard.press(key);
      await expect(current).toHaveText(title);
    }
    await page.keyboard.press('Tab');
    await expect(panel).toHaveCount(0);
    await expect(text).toBeFocused();
    await page.keyboard.type('two');
    await expectMarkdown('one\n\n> two');
    await expectCalm();
  });

  test('a mouse picks without taking the focus', async ({ page }) => {
    const {
      focusEnd, row, current, text, panel, expectCalm,
    } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.type(' /');
    await row('Heading 3').hover();
    await expect(current).toHaveText('Heading 3');
    await row('Heading 3').click();
    await expect(panel).toHaveCount(0);
    await expect(text).toBeFocused();
    await page.keyboard.type('two');
    // The words stay; the heading starts below them.
    await expect(text.locator('h3')).toHaveText('two');
    await expect(text.locator('p').first()).toHaveText(/^one/);
    await expectCalm();
  });

  test('Escape and a press elsewhere close it, and it stays closed for that slash', async ({ page }) => {
    const {
      focusEnd, panel, text, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.type(' /he');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.keyboard.type('a');
    await page.keyboard.press('Backspace');
    await expectMarkdown('one /he');
    await expect(panel).toHaveCount(0);
    // With the menu gone, Enter is the editor's again.
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(panel).toBeVisible();
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await expect(panel).toHaveCount(0);
    await expect(text.locator('p')).toHaveText(['one /he', '/']);
    await expectCalm();
  });

  test('says when nothing matches, and then gets out of the way', async ({ page }) => {
    const { text, panel, expectMarkdown, expectCalm } = await open(page);
    await text.click();
    await page.keyboard.type('/zz');
    await expect(panel).toHaveText('No matches');
    await expect(text).not.toHaveAttribute('aria-activedescendant');
    await page.keyboard.type('zzz');
    await expect(panel).toHaveCount(0);
    await page.keyboard.type(' /zz');
    await expect(panel).toHaveText('No matches');
    await page.keyboard.type(' ');
    await expect(panel).toHaveCount(0);
    await expectMarkdown('/zzzzz /zz');
    await expectCalm();
  });

  test('ordinary writing opens nothing', async ({ page }) => {
    const { text, panel, expectCalm } = await open(page);
    await text.click();
    const writing = ['and/or', '1/2', 'https://a.b/c', 'at 10:30', 'std::string', 'me@today.com', 'fun :)', 'a / b'];
    for (const words of writing) {
      await page.keyboard.type(words);
      await expect(text.locator('p').last()).toHaveText(words);
      await expect(panel).toHaveCount(0);
      await page.keyboard.press('Enter');
    }
    // So that the above cannot pass with menus that never open.
    await page.keyboard.type('/');
    await expect(panel).toBeVisible();
    await expectCalm();
  });

  test('a slash over a selection of several blocks opens in their place', async ({ page }) => {
    const { focusEnd, panel, text, expectMarkdown, expectCalm } = await open(page, { value: '# one\n\ntwo\n\n> three' });
    await focusEnd();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.type('/quo');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('all');
    await expect(text.locator('blockquote')).toHaveText('all');
    await expectMarkdown('> all');
    await expectCalm();
  });

  test('the compact editor has it too', async ({ page }) => {
    const { text, panel, expectMarkdown, expectCalm } = await open(page, { variant: 'compact' });
    await text.click();
    await page.keyboard.type('/quote');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('small');
    await expectMarkdown('> small');
    await expectCalm();
  });

  test('the text area says what is open and which row is current', async ({ page }) => {
    const { text, panel, expectCalm } = await open(page);
    await text.click();
    await expect(text).not.toHaveAttribute('aria-expanded');
    await page.keyboard.type('/');
    await expect(text).toHaveAttribute('aria-expanded', 'true');
    const list = page.getByRole('listbox', { name: 'Blocks' });
    await expect(list).toBeVisible();
    await expect(text).toHaveAttribute('aria-controls', await list.getAttribute('id'));
    await page.keyboard.press('ArrowDown');
    const id = await panel.getByRole('option', { name: 'Heading 1' }).getAttribute('id');
    await expect(text).toHaveAttribute('aria-activedescendant', id);
    await page.keyboard.press('Escape');
    for (const name of ['aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-haspopup']) {
      await expect(text).not.toHaveAttribute(name);
    }
    await expectCalm();
  });
});

test.describe('where the menu is', () => {
  test('it stays under its line while the page scrolls', async ({ page }) => {
    const { text, select, panel, expectCalm } = await open(page, { value: LONG });
    await select('Line 12', { cursor: true });
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.keyboard.type(' /');
    const line = text.locator('p').nth(11);
    await expect(panel).toBeVisible();
    await expect.poll(async () => Math.abs(await gapBelow(panel, line))).toBeLessThan(12);
    const before = (await line.boundingBox()).y;
    await page.evaluate(() => window.scrollBy(0, 60));
    await expect.poll(async () => (await line.boundingBox()).y).toBeLessThan(before - 40);
    await expect.poll(async () => Math.abs(await gapBelow(panel, line))).toBeLessThan(12);
    await expectCalm();
  });

  test('near the bottom it opens above, and stays above while filtering', async ({ page }) => {
    const { text, focusEnd, panel, titles, expectCalm } = await open(page, { value: LONG });
    await focusEnd();
    await page.keyboard.type(' /');
    const line = text.locator('p').last();
    const above = async () => {
      const [menu, words] = [await panel.boundingBox(), await line.boundingBox()];
      const gap = words.y - (menu.y + menu.height);
      return gap > -4 && gap < 12 && menu.y >= 0;
    };
    await expect(panel).toBeVisible();
    await expect.poll(above).toBe(true);
    await page.keyboard.type('quo');
    await expect(titles).toHaveText(['Quote']);
    await expect.poll(above).toBe(true);
    await expectCalm();
  });

  for (const host of ['sheet', 'dialog']) {
    test(`in a ${host} Escape closes the menu and not the ${host}`, async ({ page }) => {
      const {
        text, focusEnd, panel, row, emit, expectMarkdown, expectCalm,
      } = await open(page, { host, value: LONG, alone: true });
      // Counted here, as the editor marks every Escape as handled and a Vuetify
      // dialog closes all the same.
      await page.evaluate(() => {
        window.escapes = 0;
        document.addEventListener('keydown', ({ key }) => { if (key === 'Escape') window.escapes += 1; });
      });
      const escapes = () => page.evaluate(() => window.escapes);
      await focusEnd();
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(text).toBeFocused();
      expect(await escapes()).toBe(0);
      await page.keyboard.press('Escape');
      expect(await escapes()).toBe(1);
      await page.keyboard.press('Backspace');

      // Nor does a press on the menu count as one outside.
      await emit('openBlocks');
      await row('Quote').click();
      await expect(text).toBeFocused();
      await page.keyboard.type('done');
      await expectMarkdown(`${LONG}\n\n> done`);
      await expectCalm();
    });
  }
});

test.describe('opened by a button', () => {
  test('nothing is typed yet, and typing filters', async ({ page }) => {
    const {
      focusEnd, emit, text, titles, panel, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one', alone: true });
    await focusEnd();
    await page.keyboard.press('Enter');
    await emit('openBlocks');
    await expect(titles).toHaveCount(6);
    const hint = () => text.locator('p').last()
      .evaluate(line => getComputedStyle(line, '::before').content);
    expect(await hint()).toBe('"Type to filter"');
    await page.keyboard.type('head');
    await expect(titles).toHaveCount(3);
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    await page.keyboard.type('two');
    await expectMarkdown('one\n\n# two');
    await expectCalm();
  });

  test('emoji start with well known ones', async ({ page }) => {
    const {
      focusEnd, emit, row, titles, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one' });
    await focusEnd();
    await emit('openEmoji');
    await expect(row('heart')).toBeVisible();
    await page.keyboard.type('rocket');
    await expect(titles.first()).toHaveText('rocket');
    await page.keyboard.press('Enter');
    await page.keyboard.type('!');
    await expectMarkdown('one🚀!');
    await expectCalm();
  });
});

test.describe('emoji', () => {
  test('two letters suggest, Enter puts in the character', async ({ page }) => {
    const { focusEnd, panel, current, expectMarkdown, expectCalm } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.type(' :t');
    await expect(panel).toHaveCount(0);
    await page.keyboard.type('ad');
    await expect(current).toHaveText('tada');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' two');
    await expectMarkdown('one 🎉 two');
    await expectCalm();
  });

  test('a name typed in full becomes the character', async ({ page }) => {
    const { focusEnd, panel, text, expectMarkdown, expectCalm } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.type(' :smile:');
    await expectMarkdown('one 😄');
    await expect(panel).toHaveCount(0);
    await page.keyboard.press(`${MOD}+z`);
    await expect(text).toHaveText('one :smile:');
    await expectCalm();
  });

  test('the space after a word that matches nothing is just a space', async ({ page }) => {
    const { focusEnd, panel, expectMarkdown, expectCalm } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.type(' :smi two');
    await expect(panel).toHaveCount(0);
    await expectMarkdown('one :smi two');
    await expectCalm();
  });
});

test.describe('an input method', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'composition is driven through Chromium');

  test('filters while composing and is not cut short', async ({ page }) => {
    const { focusEnd, current, text, titles, expectMarkdown, expectCalm } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const client = await page.context().newCDPSession(page);
    const compose = words => client.send('Input.imeSetComposition', {
      text: words, selectionStart: words.length, selectionEnd: words.length,
    });
    await compose('q');
    await compose('qu');
    await expect(titles).toHaveText(['Quote']);
    await compose('quo');
    await expect(text.locator('p').last()).toHaveText('/quo');
    await client.send('Input.insertText', { text: 'quo' });
    await expect(text.locator('p').last()).toHaveText('/quo');
    await expect(current).toHaveText('Quote');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await expectMarkdown('one\n\n> two');
    await expectCalm();
  });

  test('picking in the middle of a composition replaces all of it', async ({ page }) => {
    const { focusEnd, row, text, expectMarkdown, expectCalm } = await open(page, { value: 'one' });
    await focusEnd();
    await page.keyboard.type(' @');
    const client = await page.context().newCDPSession(page);
    await page.evaluate(() => { window.harness.editor.storage.slash.menus.dates.search = () => [{ id: 'day', title: 'Someday', text: 'Someday' }]; });
    await client.send('Input.imeSetComposition', { text: 'so', selectionStart: 2, selectionEnd: 2 });
    await row('Someday').click();
    await expect(text).toBeFocused();
    await expectMarkdown('one Someday');
    await expectCalm();
  });
});

test.describe('dates', () => {
  // 29 Dec 2026, 23:30 UTC: the 30th on Kiritimati, still the 29th in Pago Pago.
  for (const [timezoneId, today, tomorrow] of [
    ['Pacific/Kiritimati', 'Wed, 30 Dec 2026', 'Thu, 31 Dec 2026'],
    ['Pacific/Pago_Pago', 'Tue, 29 Dec 2026', 'Wed, 30 Dec 2026'],
  ]) {
    test.describe(timezoneId, () => {
      test.use({ timezoneId });

      test('are the person\'s own days, in plain text', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-29T23:30:00Z'));
        const { focusEnd, row, current, expectMarkdown, expectCalm } = await open(page, { value: 'due' });
        await focusEnd();
        await page.keyboard.type(' @');
        await expect(row('Today')).toContainText(today);
        await page.keyboard.press('Enter');
        await expectMarkdown(`due ${today}`);
        await page.keyboard.type(' or @tom');
        await expect(current).toHaveText('Tomorrow');
        await page.keyboard.press('Tab');
        await expectMarkdown(`due ${today} or ${tomorrow}`);
        await expectCalm();
      });
    });
  }

  test('take several words, and give up when they are not a date', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 29, 12));
    const { focusEnd, panel, current, expectMarkdown, expectCalm } = await open(page, { value: 'due' });
    await focusEnd();
    await page.keyboard.type(' @next fri');
    await expect(current).toHaveText('Next Friday');
    await page.keyboard.press('Enter');
    await expectMarkdown('due Fri, 8 Jan 2027');
    await page.keyboard.type(' @in 3 days');
    await expect(current).toBeVisible();
    await page.keyboard.press('Enter');
    await expectMarkdown('due Fri, 8 Jan 2027 Fri, 1 Jan 2027');
    await page.keyboard.type(' @tomas');
    await expect(panel).toHaveCount(0);
    await expectCalm();
  });
});
