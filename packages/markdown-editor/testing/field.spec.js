/**
 * The editor as people meet it: behind the preview of packages/ui MarkdownField.
 * Going to Edit and back moves no word, though the editor has a handle.
 */
const { test, expect } = require('@playwright/test');
const { PICTURE, TEXT } = require('./everything');
const { fakeWeb } = require('../features/media/fakeWeb');
const { differences, settled, words } = require('./words');

const VALUE = `${TEXT}\n\n${PICTURE}\n\nend`;

async function open(page, value = VALUE) {
  await fakeWeb(page, { allow: ['fonts.googleapis.com', 'fonts.gstatic.com'] });
  const app = process.env.APP && { app: 1 };
  await page.goto(`/?${new URLSearchParams({ host: 'field', value, ...app })}`);
  return {
    field: page.locator('.rn-mdf'),
    preview: page.getByTestId('markdown-preview'),
    text: page.locator('.rn-markdown--editable'),
    toggle: page.getByTestId('markdown-toggle'),
    grip: page.getByRole('button', { name: 'Block options' }),
    row: name => page.getByRole('option', { name }),
    errors: () => page.evaluate(() => window.harness.errors),
    last: () => page.evaluate(() => window.harness.changes[window.harness.changes.length - 1]),
  };
}

test('no word moves or changes its type between Preview and Edit', async ({ page }) => {
  const {
    field, preview, text, toggle, errors,
  } = await open(page);
  await settled(page, preview);
  const read = await words(field);
  expect(Object.keys(read)).toEqual(expect.arrayContaining(['CONTRIBUTION', 'Title', 'boxed', 'heavy', 'end']));

  await toggle.click();
  await expect(text).toBeFocused();
  await settled(page, text);
  expect(differences(await words(field), read)).toEqual([]);

  await toggle.click();
  await settled(page, preview);
  expect(differences(await words(field), read)).toEqual([]);
  expect(await errors()).toEqual([]);
});

test('the grip fits beside the text, and does what the plus has no room for', async ({ page }) => {
  const {
    field, preview, text, grip, row, errors, last,
  } = await open(page, '# Title\n\nfirst\n\n- item');
  await preview.getByText('first').click();
  await expect(text).toBeFocused();
  const outline = await field.getByTestId('markdown-editor').boundingBox();
  for (const name of ['Title', 'first', 'item']) {
    const line = text.getByText(name, { exact: true });
    await line.hover();
    const box = await grip.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(outline.x);
    expect(box.x + box.width).toBeLessThanOrEqual((await line.boundingBox()).x + 0.5);
    expect(box.width).toBeGreaterThanOrEqual(12);
  }
  await expect(page.getByRole('button', { name: 'Add a line below' })).toHaveCount(0);

  await text.getByText('first', { exact: true }).hover();
  await grip.click();
  await row('Add below').click();
  await expect(page.locator('.rn-md-panel:visible').getByRole('option').first()).toBeVisible();
  await page.keyboard.type('quote');
  await page.keyboard.press('Enter');
  await page.keyboard.type('new');
  await expect.poll(last).toBe('# Title\n\nfirst\n\n> new\n\n- item');
  expect(await errors()).toEqual([]);
});

/** What each popup needs to open, with the cursor at the end of the text. */
const POPUPS = {
  'the slash menu': editor => editor.emit('openBlocks'),
  'the emoji menu': editor => editor.emit('openEmoji'),
  'the block menu': editor => editor.emit('openBlockMenu', {}),
  'the link form': editor => editor.emit('openLink'),
  'the picture form': editor => editor.emit('openImage'),
  'the format bar': editor => editor.commands.setTextSelection({ from: 2, to: 5 }),
};

Object.keys(POPUPS).forEach((name) => {
  test(`${name} goes with the editor`, async ({ page }) => {
    const { preview, text, errors } = await open(page, 'some words');
    await preview.click();
    await expect(text).toBeFocused();
    await page.evaluate(`(${POPUPS[name]})(document.querySelector('.rn-markdown--editable').editor)`);
    const popups = page.locator('.rn-md-panel:visible');
    await expect(popups).not.toHaveCount(0);
    await page.evaluate(() => window.harness.component.flush());
    await expect(preview).toBeVisible();
    await expect(page.locator('.rn-md-panel')).toHaveCount(0);
    expect(await errors()).toEqual([]);
  });
});
