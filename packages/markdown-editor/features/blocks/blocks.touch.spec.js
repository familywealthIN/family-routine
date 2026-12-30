const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');

const features = ['blocks'];

test('a phone has no handle and no space for one', async ({ page }) => {
  const { text, expectCalm } = await open(page, { features, value: 'one\n\ntwo', host: 'sheet' });
  await text.getByText('one').tap();
  await expect(text).toBeFocused();
  await expect(page.getByTestId('block-handle')).toHaveCount(0);
  expect(await text.evaluate(element => getComputedStyle(element).paddingLeft)).toBe('10px');
  await expectCalm();
});

test('the menu opens for another button, and leaves the cursor in the text', async ({ page }) => {
  const {
    select, panel, expectMarkdown, expectCalm,
  } = await open(page, { features, value: 'one\n\ntwo\n\nthree', host: 'sheet' });
  const row = name => panel.getByRole('option', { name });
  const openMenu = () => page.evaluate(() => window.harness.editor.emit('openBlockMenu', {}));
  await select('two', { cursor: true });
  await openMenu();
  await expect(panel).toBeVisible();
  // A field would bring its own keyboard and hide half the rows.
  await expect(panel.getByRole('combobox')).toHaveCount(0);
  await row('Turn into').tap();
  await row('Heading 2').tap();
  await expectMarkdown('one\n\n## two\n\nthree');
  await page.keyboard.type('!');
  await expectMarkdown('one\n\n## two!\n\nthree');
  await openMenu();
  await row('Move up').tap();
  await expectMarkdown('## two!\n\none\n\nthree');
  await expectCalm();
});
