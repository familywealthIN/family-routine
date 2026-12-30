/**
 * Edit and Preview are the same text in the same type: every word of every
 * kind of block, with all features on, wherever the editor is shown.
 */
const { test, expect } = require('@playwright/test');
const { PICTURE, TEXT } = require('./everything');
const { fakeWeb } = require('../features/media/fakeWeb');
const { open } = require('./page');
const { differences, settled, words } = require('./words');

const FONTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const VALUE = `${TEXT}\n\n${PICTURE}\n\nend`;

for (const host of ['page', 'sheet', 'dialog']) {
  for (const variant of ['default', 'compact']) {
    test(`every word is where the preview has it, in the same type (${variant}, ${host})`, async ({ page }) => {
      await fakeWeb(page, { allow: FONTS });
      const { text, view, expectCalm } = await open(page, {
        value: VALUE, view: 1, host, variant,
      });
      await settled(page, text, view);
      const shown = await words(view);
      // One from the first block, one from the last, and most in between.
      expect(Object.keys(shown)).toEqual(expect.arrayContaining([
        'Title', 'bold', 'squared', 'deeper', 'subtask', 'listed', 'Summary', 'boxed', 'answer', 'heavy', '345', 'end',
      ]));
      expect(shown.Title.font).toContain('Plus Jakarta Sans');
      expect(differences(await words(text), shown)).toEqual([]);
      await expectCalm();
    });
  }
}

test("the app's own styles change no word, in either of them", async ({ page }) => {
  await fakeWeb(page, { allow: FONTS });
  const look = async (options) => {
    const { text, view, expectCalm } = await open(page, { value: VALUE, view: 1, ...options });
    await settled(page, text, view);
    await expectCalm();
    return [await words(text), await words(view)];
  };
  const [text, view] = await look();
  const [textInApp, viewInApp] = await look({ app: 1 });
  // Proof that they were there.
  await expect(page.locator('.application')).toHaveCSS('display', 'flex');
  expect(differences(textInApp, text)).toEqual([]);
  expect(differences(viewInApp, view)).toEqual([]);
});

test('nothing moves when the editor arrives after the text', async ({ page }) => {
  await fakeWeb(page, { allow: FONTS });
  const { text } = await open(page, { value: VALUE, lazy: 1 });
  await settled(page, text);
  const root = page.locator('.markdown-editor');
  const arrived = await words(root);
  const left = async () => (await root.getByText('Title', { exact: true }).boundingBox()).x;
  const before = await left();

  await page.evaluate(() => { window.harness.component.state = 'loading'; });
  await expect(page.locator('.markdown-editor__surface--loading')).toBeVisible();
  await settled(page, root);
  expect(differences(await words(root), arrived)).toEqual([]);
  expect(Math.abs(await left() - before)).toBeLessThan(1);
});

test('typing changes no word but the one that is typed', async ({ page }) => {
  await fakeWeb(page, { allow: FONTS });
  const { text, select, expectMarkdown } = await open(page, { value: VALUE });
  await settled(page, text);
  const before = await words(text);
  await select('closing', { cursor: true });
  await page.keyboard.type('s');
  await expectMarkdown(VALUE.replace('closing', 'closings'));
  const { closings, ...others } = await words(text);
  const { closing, ...rest } = before;
  expect(differences(others, rest)).toEqual([]);
  expect(differences({ word: { ...closings, width: 0 } }, { word: { ...closing, width: 0 } })).toEqual([]);
});
