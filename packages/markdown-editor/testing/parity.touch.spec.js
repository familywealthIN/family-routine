/** As parity.spec.js, on phones: another font size for iOS, no gutter. */
const { test, expect } = require('@playwright/test');
const { PICTURE, TEXT } = require('./everything');
const { fakeWeb } = require('../features/media/fakeWeb');
const { open } = require('./page');
const { differences, settled, words } = require('./words');

const FONTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

for (const host of ['page', 'sheet', 'dialog']) {
  test(`every word is where the preview has it, in the same type (${host})`, async ({ page }) => {
    await fakeWeb(page, { allow: FONTS });
    const { text, view, focusEnd, expectCalm } = await open(page, {
      value: `${TEXT}\n\n${PICTURE}\n\nend`, view: 1, host,
    });
    await settled(page, text, view);
    const shown = await words(view);
    expect(shown.Title.font).toContain('Plus Jakarta Sans');
    expect(differences(await words(text), shown)).toEqual([]);
    // Nor does it move once the cursor is in it.
    await focusEnd();
    expect(differences(await words(text), shown)).toEqual([]);
    const isWide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(isWide).toBe(false);
    await expectCalm();
  });
}
