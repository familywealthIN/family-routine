const { test, expect } = require('@playwright/test');
const { open: openPage } = require('../../testing/page');

const TABLE = '| a | b |\n| --- | --- |\n| c | d |\n| e | f |';

const open = async (page, { features = ['table'], value = TABLE, ...options } = {}) => {
  const editor = await openPage(page, { features, value, ...options });
  const button = name => page.getByRole('button', { name, exact: true });
  const menu = page.getByTestId('table-menu');
  return {
    ...editor,
    menu,
    cell: words => editor.text.locator('th, td').filter({ hasText: new RegExp(`^${words}$`) }),
    rowHandle: button('Row options'),
    columnHandle: button('Column options'),
    item: name => menu.getByRole('option', { name, exact: true }),
  };
};

/** Whether a finger at `dx`, `dy` from the middle of `locator` still hits it. */
const isHit = (locator, dx, dy) => locator.evaluate((element, [x, y]) => {
  const box = element.getBoundingClientRect();
  const at = document.elementFromPoint(box.left + box.width / 2 + x, box.top + box.height / 2 + y);
  return element.contains(at);
}, [dx, dy]);

const scrollsSideways = page => page.evaluate(() => (
  [document.scrollingElement, ...document.querySelectorAll('.sheet__panel, .markdown-editor__surface')]
    .some(element => element.scrollWidth > element.clientWidth)
));

test('the handles are at the cell with the cursor, and large enough', async ({ page }) => {
  const {
    cell, menu, rowHandle, columnHandle, expectCalm,
  } = await open(page, { value: `One\n\n${TABLE}` });
  await expect(rowHandle).toHaveCount(0);
  await cell('d').tap();
  const [target, row, column] = await Promise.all(
    [cell('d'), rowHandle, columnHandle].map(locator => locator.boundingBox()),
  );
  expect(Math.abs(row.y + row.height / 2 - target.y - target.height / 2)).toBeLessThan(2);
  expect(Math.abs(column.x + column.width / 2 - target.x - target.width / 2)).toBeLessThan(2);
  expect(row.height).toBeGreaterThanOrEqual(40);
  expect(column.height).toBeGreaterThanOrEqual(40);
  expect(column.width).toBeGreaterThanOrEqual(40);
  for (const [dx, dy] of [[0, -19], [0, 19], [-19, 0], [19, 0]]) {
    expect(await isHit(columnHandle, dx, dy), `column ${dx}, ${dy}`).toBe(true);
  }
  expect(await isHit(rowHandle, 0, -19)).toBe(true);
  expect(await isHit(rowHandle, 0, 19)).toBe(true);
  // Bars at the edges are for the pointer only.
  await expect(page.locator('.rn-md-table-add')).toHaveCount(0);

  // The start of the text is still for the finger that wants to write there.
  await cell('c').tap({ position: { x: 14, y: 18 } });
  await page.keyboard.type('!');
  await expect(cell('(!c|c!)')).toBeVisible();
  await expect(menu).toBeHidden();
  await expectCalm();
});

test('the menus work by tapping, in a sheet, and the text keeps the focus', async ({ page }) => {
  const {
    cell, text, menu, item, rowHandle, columnHandle, expectMarkdown, expectCalm,
  } = await open(page, { host: 'sheet', features: ['table', 'touchbar'] });
  await cell('c').tap();
  await rowHandle.tap();
  expect((await item('Insert below').boundingBox()).height).toBeGreaterThanOrEqual(40);
  await item('Insert below').tap();
  await expect(menu).toBeHidden();
  await expect(text).toBeFocused();
  await page.keyboard.type('x');
  await expectMarkdown('| a | b |\n| --- | --- |\n| c | d |\n| x |  |\n| e | f |');

  await columnHandle.tap();
  await item('Align right').tap();
  await expect(cell('x')).toHaveCSS('text-align', 'right');
  await columnHandle.tap();
  await item('Delete column').tap();
  await expectMarkdown('| b |\n| --- |\n| d |\n|  |\n| f |');
  await rowHandle.tap();
  await item('Delete table').tap();
  await expectMarkdown('');
  await expectCalm();
});

test('a wide table scrolls in its own box, and the handle goes with its column', async ({ page }) => {
  const words = Array.from({ length: 8 }, (_, index) => `Column ${index}`).join(' | ');
  const value = `| ${words} |\n|${' --- |'.repeat(8)}\n| ${words} |`;
  const {
    text, columnHandle, expectCalm,
  } = await open(page, { value, host: 'sheet' });
  expect(await scrollsSideways(page)).toBe(false);
  await text.locator('td').nth(1).tap();
  const x = async () => (await columnHandle.boundingBox()).x;
  const before = await x();
  const box = text.locator('.rn-md-table');
  await box.evaluate((element) => { element.scrollLeft = 60; });
  await expect.poll(x).toBeLessThan(before - 30);
  await box.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  await expect(columnHandle).toHaveCount(0);
  expect(await scrollsSideways(page)).toBe(false);
  await expectCalm();
});
