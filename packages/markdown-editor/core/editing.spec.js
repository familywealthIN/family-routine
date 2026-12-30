const { test, expect } = require('@playwright/test');
const { MOD, open } = require('../testing/page');

test('typing writes markdown', async ({ page }) => {
  const { text, expectMarkdown, expectCalm } = await open(page, { features: [] });
  await text.click();
  await page.keyboard.type('# Title');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Some **bold** and a link https://example.com now');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('second line');
  await expectMarkdown('# Title\n\nSome **bold** and a link https://example.com now\nsecond line');
  await expect(text.locator('h1')).toHaveText('Title');
  await expect(text.locator('strong')).toHaveText('bold');
  await expect(text.locator('a')).toHaveAttribute('href', 'https://example.com');
  await expectCalm();
});

test('undo takes back an edit', async ({ page }) => {
  const { focusEnd, expectMarkdown } = await open(page, { features: [], value: 'one' });
  await focusEnd();
  await page.keyboard.type(' two');
  await expectMarkdown('one two');
  await page.keyboard.press(`${MOD}+z`);
  await expectMarkdown('one');
});

test('a bare address stops being a link when it is broken up', async ({ page }) => {
  const { text, select, expectMarkdown } = await open(page, { features: [], value: 'https://example.com' });
  await expect(text.locator('a')).toHaveCount(1);
  await select('https:', { cursor: true });
  await page.keyboard.type(' ');
  await expectMarkdown('https: //example.com');
  await expect(text.locator('a')).toHaveText('//example.com');
});

test('pressing below the text continues at its end', async ({ page }) => {
  const { text, expectMarkdown } = await open(page, { features: [], value: 'one' });
  const surface = page.locator('.markdown-editor__surface');
  const box = await surface.boundingBox();
  await surface.click({ position: { x: 100, y: box.height - 6 } });
  await expect(text).toBeFocused();
  await page.keyboard.type('!');
  await expectMarkdown('one!');
});

test('a note that does not end in a paragraph can be focused at its end', async ({ page }) => {
  const { focusEnd, expectMarkdown, expectCalm } = await open(page, { features: [], value: 'one\n\n# two' });
  await focusEnd();
  await expectMarkdown('one\n\n# two');
  await page.keyboard.type('three');
  await expectMarkdown('one\n\n# two\n\nthree');
  await page.keyboard.press(`${MOD}+z`);
  await expectMarkdown('one\n\n# two');
  await expectCalm();
});

test('the placeholder shows only while there is nothing', async ({ page }) => {
  const { text, focusEnd } = await open(page, { features: [], placeholder: 'Describe it' });
  await expect(text.locator('.is-empty')).toHaveAttribute('data-placeholder', 'Describe it');
  await focusEnd();
  await page.keyboard.type('a');
  await expect(text.locator('.is-empty')).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await expect(text.locator('.is-empty')).toHaveAttribute('data-placeholder', 'Describe it');
});
