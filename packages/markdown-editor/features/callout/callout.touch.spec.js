const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');

test('the icon and the kinds are big enough for a finger, and leave the keyboard down', async ({ page }) => {
  const { text, expectMarkdown, expectCalm } = await open(page, { features: ['callout'], value: '> [!NOTE]\n> One' });
  const icon = text.locator('.rn-md-callout__icon');
  for (const [dx, dy] of [[-19, 0], [19, 0], [0, -19], [0, 19]]) {
    const isHit = await icon.evaluate((element, [x, y]) => {
      const box = element.getBoundingClientRect();
      return element === document.elementFromPoint(box.left + box.width / 2 + x, box.top + box.height / 2 + y);
    }, [dx, dy]);
    expect(isHit, `${dx}, ${dy}`).toBe(true);
  }
  await icon.tap();
  const tip = page.getByTestId('callout-kinds').getByRole('option', { name: 'Tip' });
  expect((await tip.boundingBox()).height).toBeGreaterThanOrEqual(40);
  await tip.tap();
  await expect(page.getByTestId('callout-kinds')).toBeHidden();
  await expect(text).not.toBeFocused();
  await expectMarkdown('> [!TIP]\n> One');
  await expectCalm();
});
