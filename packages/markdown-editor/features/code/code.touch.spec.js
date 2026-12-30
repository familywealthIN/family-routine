const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');

const fenced = (text, info = '') => `\`\`\`${info}\n${text}\n\`\`\``;
const LONG = `const long = '${'far past the edge '.repeat(20)}';`;

for (const host of ['page', 'sheet']) {
  test(`the language is a tap away and the keyboard stays as it is, in a ${host}`, async ({ page }) => {
    const { text, panel, select, expectMarkdown, expectCalm } = await open(page, {
      features: ['code'], value: fenced('a = 1', 'js'), host,
    });
    const language = text.getByRole('button', { name: /^Language/ });
    await expect(language).toBeVisible();
    await expect(text.locator('.rn-code__bar')).toHaveCSS('opacity', '1');
    expect((await language.boundingBox()).height).toBeGreaterThanOrEqual(40);

    await select('a = 1', { cursor: true });
    await text.evaluate((element) => {
      window.blurs = 0;
      element.addEventListener('blur', () => { window.blurs += 1; });
    });
    await language.tap();
    await expect(panel).toBeVisible();
    await expect(panel.getByPlaceholder('Search languages')).not.toBeFocused();
    await panel.getByRole('option', { name: 'Python' }).tap();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => window.blurs)).toBe(0);
    await page.keyboard.type('0');
    await expectMarkdown(fenced('a = 10', 'python'));
    await expectCalm();
  });
}

test('picking a language without having touched the text brings no keyboard', async ({ page }) => {
  const { text, panel, expectMarkdown, expectCalm } = await open(page, {
    features: ['code'], value: fenced('a', 'js'),
  });
  await text.getByRole('button', { name: /^Language/ }).tap();
  await panel.getByRole('option', { name: 'Go', exact: true }).tap();
  await expectMarkdown(fenced('a', 'go'));
  await expect(text).not.toBeFocused();
  await expectCalm();
});

test('the copy button is there, clear of the code, in the editor and the view', async ({ page }) => {
  await page.addInitScript(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copied.push(text); } },
    });
  });
  const { text, view, expectCalm } = await open(page, {
    features: ['code'], value: fenced(LONG, 'js'), view: 1,
  });
  for (const root of [text, view]) {
    const copy = root.getByRole('button', { name: 'Copy code' });
    const button = await copy.boundingBox();
    const pre = await root.locator('pre').boundingBox();
    expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(40);
    expect(button.y + button.height).toBeLessThanOrEqual(pre.y + 1);
    await copy.tap();
    await expect(root.getByRole('status')).toHaveText('Copied');
    await expect(text).not.toBeFocused();
  }
  expect(await page.evaluate(() => window.copied)).toEqual([LONG, LONG]);
  await expectCalm();
});

test('only the block scrolls sideways', async ({ page }) => {
  const { text, view } = await open(page, {
    features: ['code'], value: `> ${fenced(LONG, 'js').replace(/\n/g, '\n> ')}`, view: 1,
  });
  for (const root of [text, view]) {
    const pre = root.locator('pre');
    expect(await pre.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
    const { x, width } = await root.locator('.rn-code').boundingBox();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(page.viewportSize().width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
