const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');

for (const host of ['page', 'sheet']) {
  test(`in a ${host}, tapping a row picks it and the keyboard stays up`, async ({ page }) => {
    const { text, panel, expectMarkdown, expectCalm } = await open(page, { features: ['slash'], alone: true, host });
    await text.tap();
    await expect(text).toBeFocused();
    // The keyboard goes down on the first blur, even when focus comes back.
    await text.evaluate((element) => {
      window.blurs = 0;
      element.addEventListener('blur', () => { window.blurs += 1; });
    });
    await page.keyboard.type('/');
    const rows = panel.getByRole('option');
    await expect(rows).toHaveCount(6);
    for (const row of await rows.all()) {
      expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(40);
    }
    // Key combinations are no help on a phone; characters are.
    await expect(rows.first()).toHaveText(/Plain writing\s*$/);
    await expect(rows.nth(1)).toContainText('#');
    await page.keyboard.type('hea');
    await panel.getByRole('option', { name: 'Heading 2' }).tap();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => window.blurs)).toBe(0);
    await page.keyboard.type('Plan');
    await expectMarkdown('## Plan');
    await expectCalm();
  });
}

test('the menu keeps to the screen, and Enter picks', async ({ page }) => {
  const { focusEnd, panel, expectMarkdown, expectCalm } = await open(page, {
    features: ['slash'], value: 'A line that runs almost to the edge',
  });
  await focusEnd();
  await page.keyboard.type(' :hea');
  await expect(panel).toBeVisible();
  await expect.poll(async () => {
    const { x, width } = await panel.boundingBox();
    return x >= 0 && x + width <= page.viewportSize().width;
  }).toBe(true);
  await page.keyboard.press('Enter');
  await expectMarkdown('A line that runs almost to the edge ❤️');
  await expectCalm();
});
