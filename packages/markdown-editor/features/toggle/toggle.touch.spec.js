const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');

const VALUE = '> [!toggle]- One\n> Inside one\n\nBetween\n\n> [!toggle]+ Two\n\nBelow';

/** The element that a finger `dx`, `dy` from the middle of `locator` hits. */
const hit = (locator, dx, dy) => locator.evaluate((element, [x, y]) => {
  const box = element.getBoundingClientRect();
  const at = document.elementFromPoint(box.left + box.width / 2 + x, box.top + box.height / 2 + y);
  return element.contains(at);
}, [dx, dy]);

test('the arrow is big enough for a finger, and leaves the keyboard down', async ({ page }) => {
  const { text, expectMarkdown, expectCalm } = await open(page, { features: ['toggle'], value: VALUE });
  const arrow = text.locator('.rn-md-toggle__arrow').first();
  // 40px each way; the first line has less above it and more below.
  for (const [dx, dy] of [[-19, 0], [19, 0], [0, -17], [0, 21]]) {
    expect(await hit(arrow, dx, dy), `${dx}, ${dy}`).toBe(true);
  }
  await arrow.tap();
  await expect(text.getByText('Inside one')).toBeVisible();
  await expect(text).not.toBeFocused();
  await expectMarkdown(VALUE.replace('- One', '+ One'));
  await expectCalm();
});

test('a tap on the hint starts writing inside', async ({ page }) => {
  const { text, expectMarkdown } = await open(page, { features: ['toggle'], value: VALUE });
  await text.getByRole('button', { name: 'Empty. Click to add something.' }).tap();
  await expect(text).toBeFocused();
  await page.keyboard.type('Inside two');
  await expectMarkdown(VALUE.replace('+ Two', '+ Two\n> Inside two'));
});

test('edit and preview line up', async ({ page }) => {
  const { text, view } = await open(page, { features: ['toggle'], view: 1, value: VALUE });
  await page.evaluate(() => document.fonts.ready);
  const tops = root => root.evaluate(element => Array.from(element.querySelectorAll('.rn-md-toggle, .rn-md-toggle__title, .rn-md-toggle__empty'))
    .filter(child => child.getClientRects().length)
    .map(child => Math.round(child.getBoundingClientRect().top - element.getBoundingClientRect().top)));
  expect(await tops(text)).toEqual(await tops(view));
});
