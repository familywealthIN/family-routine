const { test, expect } = require('@playwright/test');
const { open: openPage } = require('../../testing/page');

const open = (page, options) => openPage(page, {
  features: ['toolbar'], value: 'See [the guide](https://example.com/a) now.\n\nPlain words', ...options,
});

test('there is no bar over selected text', async ({ page }) => {
  const { select, text, expectCalm } = await open(page);
  await text.tap();
  await select('words');
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 600)));
  await expect(page.getByTestId('format-bar')).toHaveCount(0);
  await expectCalm();
});

for (const host of ['page', 'sheet', 'dialog']) {
  test(`a tap on a link in a ${host} shows its card, with room for fingers`, async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await open(page, { host });
    const card = page.getByTestId('link-card');
    await text.getByRole('link').tap();
    await expect(card).toContainText('https://example.com/a');
    expect(page.context().pages()).toHaveLength(1);
    for (const button of await card.getByRole('button').all()) {
      const { width, height, x } = await button.boundingBox();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(40);
      expect(x + width).toBeLessThanOrEqual(page.viewportSize().width);
    }
    await card.getByRole('button', { name: 'Edit link' }).tap();
    const form = page.getByTestId('link-form');
    const address = form.getByLabel('Link', { exact: true });
    await expect(address).toBeFocused();
    await address.fill('example.com/b');
    await form.getByRole('button', { name: 'Save' }).tap();
    await expectMarkdown('See [the guide](https://example.com/b) now.\n\nPlain words');
    await expect(text).toBeFocused();

    await text.getByRole('link').tap();
    await card.getByRole('button', { name: 'Remove link' }).tap();
    await expectMarkdown('See the guide now.\n\nPlain words');
    await expect(card).toBeHidden();
    await expectCalm();
  });
}

test('a tap elsewhere puts the card away', async ({ page }) => {
  const { text, expectCalm } = await open(page, {
    value: 'See [the guide](https://example.com/a) now.\n\nPlain words\n\nand\n\nThe end',
  });
  const card = page.getByTestId('link-card');
  await text.getByRole('link').tap();
  await expect(card).toBeVisible();
  await text.getByText('The end').tap();
  await expect(card).toBeHidden();
  await expectCalm();
});

test('the phone toolbar can ask for a link', async ({ page }) => {
  const { select, expectMarkdown, expectCalm } = await open(page);
  await select('words');
  await page.evaluate(() => window.harness.editor.emit('openLink'));
  await expect(page.getByLabel('Link', { exact: true })).toBeFocused();
  await page.keyboard.type('example.com');
  await page.keyboard.press('Enter');
  await expectMarkdown('See [the guide](https://example.com/a) now.\n\nPlain [words](https://example.com)');
  await expectCalm();
});
