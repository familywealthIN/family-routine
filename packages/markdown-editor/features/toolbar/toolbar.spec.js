const { test, expect } = require('@playwright/test');
const { MOD, open: openPage } = require('../../testing/page');

const DOC = 'Plain words to pick.\n\nSee [the guide](https://example.com/a) now.';
const LONG = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join('\n\n');

const open = async (page, options) => {
  const editor = await openPage(page, { features: ['toolbar'], value: DOC, ...options });
  // Another font in the middle of a spec moves the words it points at.
  await page.evaluate(() => document.fonts.ready.then(() => null));
  const bar = page.getByTestId('format-bar');
  const form = page.getByTestId('link-form');
  const card = page.getByTestId('link-card');
  /** The box of `words` on screen, as they are drawn. */
  const boxOf = words => editor.text.evaluate((root, wanted) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf(wanted);
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(walker.currentNode, at);
        range.setEnd(walker.currentNode, at + wanted.length);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x, y, width, height };
      }
    }
    throw new Error(`"${wanted}" is not on screen`);
  }, words);

  return {
    ...editor,
    bar,
    form,
    card,
    boxOf,
    button: name => bar.getByRole('button', { name }),
    address: form.getByLabel('Link', { exact: true }),
    linkText: form.getByLabel('Text', { exact: true }),
    selected: () => page.evaluate(() => {
      const { doc, selection } = window.harness.editor.state;
      return doc.textBetween(selection.from, selection.to, '\n');
    }),
    /** Presses at the start of `words` and moves to their end, still pressed. */
    async dragOver(words) {
      const { x, y, width, height } = await boxOf(words);
      await page.mouse.move(x + 1, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width / 2, y + height / 2, { steps: 5 });
      await page.mouse.move(x + width, y + height / 2, { steps: 5 });
    },
  };
};

/** The panel is within the window and clear of `box`. */
async function expectClear(page, panel, boxOf) {
  await expect(async () => {
    const [own, text] = [await panel.boundingBox(), await boxOf()];
    const { width, height } = page.viewportSize();
    expect(own.x).toBeGreaterThanOrEqual(0);
    expect(own.y).toBeGreaterThanOrEqual(0);
    expect(own.x + own.width).toBeLessThanOrEqual(width);
    expect(own.y + own.height).toBeLessThanOrEqual(height);
    expect(own.y + own.height <= text.y || own.y >= text.y + text.height).toBe(true);
  }).toPass();
}

test.describe('the bar', () => {
  test('waits for the pointer to be released, and goes when the selection does', async ({ page }) => {
    const { text, bar, boxOf, dragOver, selected, expectCalm } = await open(page);
    await page.evaluate(() => {
      window.shown = [];
      const panel = document.querySelector('[data-testid="format-bar"]');
      document.addEventListener('pointermove', () => window.shown.push(!!panel && panel.checkVisibility()));
    });
    await dragOver('words to');
    // Longer than either delay, with the button still down.
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 500)));
    await expect(bar).toBeHidden();
    expect(await page.evaluate(() => window.shown.includes(true))).toBe(false);
    await page.mouse.up();
    await expect(bar).toBeVisible();
    expect(await selected()).toBe('words to');
    await expect(text).toBeFocused();
    await expectClear(page, bar, () => boxOf('words to'));

    const { x, y, height } = await boxOf('now');
    await page.mouse.click(x, y + height / 2);
    await expect(bar).toBeHidden();
    await page.mouse.dblclick(x + 4, y + height / 2);
    await expect(bar).toBeVisible();
    expect(await selected()).toBe('now');
    await expectCalm();
  });

  test('follows a keyboard selection, and typing over the text puts it away', async ({ page }) => {
    const { select, bar, selected, expectMarkdown, expectCalm } = await open(page, { value: 'one two' });
    await select('one two', { cursor: true });
    await expect(bar).toBeHidden();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect(bar).toBeVisible();
    const before = await bar.boundingBox();
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(selected).toBe('one two');
    await expect.poll(async () => (await bar.boundingBox()).x).toBeLessThan(before.x);
    await page.keyboard.type('x');
    await expect(bar).toBeHidden();
    await expectMarkdown('x');
    await expectCalm();
  });

  test('formats without losing the selection, and shows what is on', async ({ page }) => {
    const {
      select, bar, button, selected, text, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one two three' });
    await select('two');
    for (const [name, markdown] of [
      ['Bold', 'one **two** three'], ['Italic', 'one *two* three'], ['Underline', 'one ++two++ three'],
      ['Strikethrough', 'one ~~two~~ three'], ['Code', 'one `two` three'], ['Highlight', 'one ==two== three'],
    ]) {
      await expect(button(name)).toHaveAttribute('aria-pressed', 'false');
      await button(name).click();
      await expectMarkdown(markdown);
      await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
      expect(await selected()).toBe('two');
      await expect(text).toBeFocused();
      await button(name).click();
      await expectMarkdown('one two three');
    }
    await button('More formatting').click();
    await page.getByRole('option', { name: 'Subscript' }).click();
    await expectMarkdown('one ~two~ three');
    await button('More formatting').click();
    await expect(page.getByRole('option', { name: 'Subscript' })).toHaveAttribute('aria-selected', /./);
    await page.keyboard.press('Escape');
    await button('Clear formatting').click();
    await expectMarkdown('one two three');
    await expect(button('Clear formatting')).toBeDisabled();
    await expect(bar).toBeVisible();
    await expectCalm();
  });

  test('turns every selected block, and says which kind it is', async ({ page }) => {
    const {
      select, bar, button, selected, text, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo', alone: true });
    await select('one');
    await page.keyboard.press(`${MOD}+a`);
    await expect(button('Turn into')).toHaveText(/^Text/);
    await button('Turn into').click();
    await expect(page.getByTestId('format-menu').getByRole('option'))
      .toHaveText([/Text/, /Heading 1/, /Heading 2/, /Heading 3/, /Quote/]);
    await page.getByRole('option', { name: 'Heading 2' }).click();
    await expectMarkdown('## one\n\n## two');
    await expect(button('Turn into')).toHaveText(/^Heading 2/);
    await expect(text).toBeFocused();

    // By keyboard. Its own kind again changes nothing.
    await button('Turn into').click();
    await page.keyboard.type('x');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('format-menu')).toBeHidden();
    await expect(bar).toBeVisible();
    await button('Turn into').click();
    await page.getByRole('option', { name: 'Heading 2' }).click();
    await expectMarkdown('## one\n\n## two');
    expect((await selected()).trim()).toBe('one\ntwo');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('one\n\ntwo');
    await expectCalm();
  });

  test('turns blocks in the compact editor too', async ({ page }) => {
    const { select, button, expectMarkdown, expectCalm } = await open(page, {
      variant: 'compact', value: 'one\n\ntwo', host: 'dialog',
    });
    await select('two');
    await button('Turn into').click();
    await page.getByRole('option', { name: 'Quote' }).click();
    await expectMarkdown('one\n\n> two');
    await expect(button('Turn into')).toHaveText(/^Quote/);
    await expectCalm();
  });

  test('Alt-F10 goes in, arrows move, Escape comes back', async ({ page }) => {
    const {
      select, bar, button, text, selected, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one two three', host: 'sheet' });
    await select('two');
    await page.keyboard.press('Alt+F10');
    await expect(button('Turn into')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(button('Bold')).toBeFocused();
    await page.keyboard.press('Enter');
    await expectMarkdown('one **two** three');
    await expect(button('Bold')).toBeFocused();
    await page.keyboard.press('End');
    await expect(button('More formatting')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(button('Turn into')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Heading 1' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option', { name: 'Heading 1' })).toBeHidden();
    await expect(button('Turn into')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(text).toBeFocused();
    await expect(bar).toBeVisible();
    expect(await selected()).toBe('two');
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(text).toBeFocused();
    await expectCalm();
  });

  test('stays away from code, blocks chosen whole, and an editor left behind', async ({ page }) => {
    const { select, bar, text, expectCalm } = await open(page, {
      value: '---\n\n```\ncode\n```\n\nwords\n\nend',
    });
    await select('words');
    await expect(bar).toBeVisible();
    await select('code');
    await expect(bar).toBeHidden();
    await select('words');
    await expect(bar).toBeVisible();
    await text.locator('hr').click();
    await expect(bar).toBeHidden();
    await select('words');
    await expect(bar).toBeVisible();
    await page.locator('#before').click();
    await expect(bar).toBeHidden();
    await expectCalm();
  });

  test('names its buttons under the pointer, clear of the selected text', async ({ page }) => {
    const { select, bar, button, boxOf, expectCalm } = await open(page);
    await select('words');
    await button('Bold').hover();
    const tip = bar.locator('.rn-md-tip--shown');
    await expect(tip).toHaveText(process.platform === 'darwin' ? 'Bold⌘B' : 'BoldCtrl+B');
    await expectClear(page, tip, () => boxOf('words'));
    await button('Bold').click();
    await expect(tip).toHaveCount(0);
    await expectCalm();
  });

  test('stays away while text is dragged to another place', async ({ page }) => {
    const { select, bar, boxOf, selected, expectMarkdown, expectCalm } = await open(page, { value: 'one two\n\nthree' });
    await select('two');
    await expect(bar).toBeVisible();
    const [from, to] = [await boxOf('two'), await boxOf('three')];
    await page.mouse.move(from.x + 5, from.y + from.height / 2);
    await page.mouse.down();
    await expect(bar).toBeHidden();
    // On a Mac a press must last a moment before it drags text, or it selects anew.
    await page.waitForTimeout(400);
    await page.mouse.move(to.x + 20, to.y + to.height / 2, { steps: 8 });
    await page.mouse.move(to.x + to.width, to.y + to.height / 2, { steps: 8 });
    await expect(bar).toBeHidden();
    await page.mouse.up();
    await expectMarkdown('one\n\nthreetwo');
    expect(await selected()).toBe('two');
    await expect(bar).toBeVisible();
    await expectCalm();
  });

  for (const host of ['page', 'sheet', 'dialog']) {
    test(`keeps to a narrow window in a ${host}`, async ({ page }) => {
      await page.setViewportSize({ width: 330, height: 500 });
      const { select, bar, boxOf, expectCalm } = await open(page, {
        host, value: `First words of it\n\n${LONG}\n\nThe very last words`,
      });
      for (const words of ['First', 'words of it', 'Line 30', 'very last words']) {
        await select(words);
        await page.evaluate(() => window.harness.editor.commands.scrollIntoView());
        await expect(bar).toBeVisible();
        await expectClear(page, bar, () => boxOf(words));
      }
      // Nowhere is beside the text now, but the bar must still be reachable.
      await page.keyboard.press(`${MOD}+a`);
      await expect(async () => {
        const { y, height } = await bar.boundingBox();
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y + height).toBeLessThanOrEqual(500);
      }).toPass();
      await expectCalm();
    });
  }
});

test.describe('links', () => {
  for (const host of ['page', 'sheet', 'dialog']) {
    test(`adding one to selected text in a ${host}`, async ({ page }) => {
      const {
        select, bar, button, form, address, linkText, text, selected, expectMarkdown, expectCalm,
      } = await open(page, { host, value: 'one two three' });
      await select('two');
      await button('Link').click();
      await expect(address).toBeFocused();
      await expect(linkText).toHaveCount(0);
      await expect(bar).toBeHidden();
      await expect(text.locator('.rn-md-link-target')).toHaveText('two');

      // Escape gives everything back as it was.
      await page.keyboard.press('Escape');
      await expect(form).toBeHidden();
      await expect(text).toBeFocused();
      await expect(text.locator('.rn-md-link-target')).toHaveCount(0);
      expect(await selected()).toBe('two');

      await page.keyboard.press(`${MOD}+k`);
      await expect(address).toBeFocused();
      await page.keyboard.type('example.com');
      await page.keyboard.press('Enter');
      await expect(form).toBeHidden();
      await expectMarkdown('one [two](https://example.com) three');
      await expect(text).toBeFocused();
      await page.keyboard.type('!');
      await expectMarkdown('one [two](https://example.com)! three');
      await expectCalm();
    });
  }

  test('refuses an address that would run code or is none', async ({ page }) => {
    const { select, form, address, expectMarkdown, expectCalm } = await open(page, { value: 'one two' });
    await select('two');
    await page.keyboard.press(`${MOD}+k`);
    await expect(address).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(form.getByRole('alert')).toHaveText('Type an address first.');
    for (const bad of ['javascript:alert(1)', 'java script:alert(1)', 'data:text/html,x', 'some words']) {
      await address.fill(bad);
      await expect(form.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(form.getByRole('alert')).toHaveText('This does not look like a link.');
      await expect(address).toBeFocused();
    }
    await expectMarkdown('one two');
    await address.fill('me@example.com');
    await page.keyboard.press('Enter');
    await expectMarkdown('one [two](mailto:me@example.com)');
    await expectCalm();
  });

  test('with nothing selected it asks for the text too', async ({ page }) => {
    const {
      focusEnd, form, address, linkText, expectMarkdown, expectCalm,
    } = await open(page, { value: '' });
    await focusEnd();
    await page.keyboard.press(`${MOD}+k`);
    await expect(address).toBeFocused();
    await page.keyboard.type('example.com/a');
    await page.keyboard.press('Tab');
    await expect(linkText).toBeFocused();
    await page.keyboard.type('here');
    // Tab goes round, and does not leave for the page behind.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(address).toBeFocused();
    await form.getByRole('button', { name: 'Add link' }).click();
    await expectMarkdown('[here](https://example.com/a)');
    await page.keyboard.type(' and ');
    await page.keyboard.press(`${MOD}+k`);
    await page.keyboard.type('https://example.com/b');
    await page.keyboard.press('Enter');
    await expectMarkdown('[here](https://example.com/a) and https://example.com/b');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('[here](https://example.com/a) and');
    await expectCalm();
  });

  test('edits and removes the one at the cursor', async ({ page }) => {
    const {
      select, form, address, linkText, expectMarkdown, expectCalm,
    } = await open(page);
    await select('the gui', { cursor: true });
    await page.keyboard.press(`${MOD}+k`);
    await expect(address).toHaveValue('https://example.com/a');
    await expect(linkText).toHaveValue('the guide');
    await address.fill('https://example.com/b');
    await linkText.fill('that book');
    await page.keyboard.press('Enter');
    await expectMarkdown('Plain words to pick.\n\nSee [that book](https://example.com/b) now.');
    await select('that bo', { cursor: true });
    await page.keyboard.press(`${MOD}+k`);
    await form.getByRole('button', { name: 'Remove link' }).click();
    await expectMarkdown('Plain words to pick.\n\nSee that book now.');
    await expect(form).toBeHidden();
    await expectCalm();
  });

  test('the form closes when the text changes under it, and on a press elsewhere', async ({ page }) => {
    const { select, form, boxOf, expectCalm } = await open(page);
    await select('words');
    await page.keyboard.press(`${MOD}+k`);
    await expect(form).toBeVisible();
    const { x, y, height } = await boxOf('Plain');
    await page.mouse.click(x + 2, y + height / 2);
    await expect(form).toBeHidden();
    await select('words');
    await page.keyboard.press(`${MOD}+k`);
    await expect(form).toBeVisible();
    await page.evaluate(() => window.harness.setValue('Something else'));
    await expect(form).toBeHidden();
    await expectCalm();
  });

  test('the pointer on a link shows where it goes', async ({ page }) => {
    const { text, card, markdown, expectMarkdown, expectCalm } = await open(page);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: (words) => { window.copied = words; return Promise.resolve(); } },
      });
    });
    const link = text.getByRole('link', { name: 'the guide' });
    await link.hover();
    await expect(card).toContainText('https://example.com/a');
    // Onto the card and it stays; off both and it goes.
    await card.getByRole('button', { name: 'Copy link' }).hover();
    await card.getByRole('button', { name: 'Copy link' }).click();
    await expect(card.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => window.copied)).toBe('https://example.com/a');
    await page.mouse.move(2, 2);
    await expect(card).toBeHidden();
    await link.hover();
    await card.getByRole('button', { name: 'Remove link' }).click();
    await expect(card).toBeHidden();
    await expectMarkdown('Plain words to pick.\n\nSee the guide now.');
    expect(await markdown()).not.toContain('example');
    await expectCalm();
  });

  test('so does the cursor resting in it, until Escape or typing', async ({ page }) => {
    const { select, card, text, expectMarkdown, expectCalm } = await open(page, {
      host: 'sheet', value: 'See [guide](https://example.com/a) now.',
    });
    await select('See g', { cursor: true });
    await expect(card).toBeVisible();
    await expect(text).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.keyboard.press('ArrowRight');
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 500)));
    await expect(card).toBeHidden();
    // Out and in again asks again.
    await select('See', { cursor: true });
    await select('See gu', { cursor: true });
    await expect(card).toBeVisible();
    await page.keyboard.type('x');
    await expect(card).toBeHidden();
    await expectMarkdown('See [guxide](https://example.com/a) now.');
    await expectCalm();
  });

  test('a click places the cursor, and with Mod it opens', async ({ page }) => {
    const {
      text, boxOf, selected, card, expectMarkdown, expectCalm,
    } = await open(page, { host: 'dialog' });
    await page.context().route('**/example.com/**', route => route.fulfill({ body: 'there' }));
    const { x, y, width, height } = await boxOf('the guide');
    const at = [x + width / 2, y + height / 2];
    await page.mouse.click(...at);
    await expect(text).toBeFocused();
    expect(page.context().pages()).toHaveLength(1);
    expect(page.url()).toContain('localhost');
    expect(await selected()).toBe('');

    for (const press of [
      async () => {
        await page.keyboard.down(MOD);
        await page.mouse.click(...at);
        await page.keyboard.up(MOD);
      },
      () => card.getByRole('button', { name: /^Open/ }).click(),
    ]) {
      const opened = page.context().waitForEvent('page');
      await press();
      const there = await opened;
      await there.waitForLoadState();
      expect(there.url()).toBe('https://example.com/a');
      expect(await there.evaluate(() => window.opener)).toBe(null);
      await there.close();
    }
    await expectMarkdown(DOC);
    await expectCalm();
  });

  test('taking the link off an address keeps it plain', async ({ page }) => {
    const { text, focusEnd, card, expectMarkdown, expectCalm } = await open(page, { value: '', view: 1 });
    await focusEnd();
    await page.keyboard.type('see https://example.com/a now');
    const link = text.getByRole('link');
    await expect(link).toHaveText('https://example.com/a');
    await link.hover();
    await card.getByRole('button', { name: 'Remove link' }).click();
    await expectMarkdown('see https\\://example.com/a now');
    await page.keyboard.type(' then');
    await expect(text).toHaveText('see https://example.com/a now then');
    await expect(link).toHaveCount(0);
    await expect(page.locator('.rn-markdown--view')).toHaveText('see https://example.com/a now then');
    await expect(page.locator('.rn-markdown--view a')).toHaveCount(0);
    await expectCalm();
  });
});

test.describe('typing markdown', () => {
  test('formats as it is typed, and Backspace gives back what was typed', async ({ page }) => {
    const { text, focusEnd, expectMarkdown, expectCalm } = await open(page, { value: '' });
    await focusEnd();
    await page.keyboard.type('a **b** ==c== ~~d~~ ++e++ x^2^ H~2~O *i* `k` ');
    await expectMarkdown('a **b** ==c== ~~d~~ ++e++ x^2^ H~2~O *i* `k`');
    for (const [tag, words] of Object.entries({
      strong: 'b', mark: 'c', u: 'e', sup: '2', sub: '2', em: 'i', code: 'k',
    })) await expect(text.locator(tag === 'u' ? 'u, ins' : tag)).toHaveText(words);
    await page.keyboard.type('**x**');
    await expect(text.locator('strong')).toHaveCount(2);
    await page.keyboard.press('Backspace');
    await expect(text.locator('strong')).toHaveCount(1);
    await expect(text).toHaveText('a b c d e x2 H2O i k **x**');
    await page.keyboard.type(' [here](example.com)');
    await expect(text.getByRole('link')).toHaveText('here');
    await page.keyboard.press(`${MOD}+z`);
    await expect(text).toHaveText('a b c d e x2 H2O i k **x** [here](example.com)');
    await expectCalm();
  });

  test('an address pasted over text links it', async ({ page }) => {
    const { select, text, expectMarkdown, expectCalm } = await open(page, { value: 'one two three' });
    const paste = words => text.evaluate((element, plain) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', plain);
      element.dispatchEvent(new ClipboardEvent('paste', {
        clipboardData, bubbles: true, cancelable: true,
      }));
    }, words);
    await select('two');
    await paste('https://example.com/a');
    await expectMarkdown('one [two](https://example.com/a) three');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('one two three');
    await expectCalm();
  });
});
