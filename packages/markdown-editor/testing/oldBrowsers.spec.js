/** The editor on the oldest iPhones the app installs on (iOS 15.0). */
const { test, expect } = require('@playwright/test');
const { TEXT } = require('./everything');

test('writes on a browser from before iOS 15.4', async ({ page }) => {
  await page.addInitScript(() => {
    delete Object.hasOwn;
    delete window.structuredClone;
    ['at', 'findLast', 'findLastIndex', 'toReversed', 'toSorted', 'toSpliced', 'with']
      .forEach((name) => { delete Array.prototype[name]; });
    delete String.prototype.at;
  });
  await page.goto(`/?${new URLSearchParams({ value: `${TEXT}\n\nend` })}`);
  const text = page.locator('.rn-markdown--editable');
  await text.getByText('end', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/to-do');
  await page.getByRole('option', { name: 'To-do list' }).click();
  await page.keyboard.type('**milk** now');
  await expect.poll(() => page.evaluate(() => window.harness.changes[window.harness.changes.length - 1]))
    .toMatch(/end\n\n- \[ \] \*\*milk\*\* now$/);
  expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
});
