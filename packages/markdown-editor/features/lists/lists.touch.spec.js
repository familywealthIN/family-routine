const { test, expect } = require('@playwright/test');
const { open } = require('../../testing/page');

const VALUE = '- [ ] one\n- [ ] two\n- [ ] three';

const box = (root, name) => root.getByRole('checkbox', { name, exact: true });

const middle = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2 };
};

for (const host of ['page', 'sheet']) {
  test(`a tap ticks in the text and brings no keyboard, in a ${host}`, async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await open(page, { features: ['lists'], value: VALUE, host });
    await box(text, 'two').tap();
    await expectMarkdown('- [ ] one\n- [x] two\n- [ ] three');
    await expect(text).not.toBeFocused();
    await box(text, 'two').tap();
    await expectMarkdown(VALUE);
    await expectCalm();
  });
}

test('while writing, a tap on a box keeps the keyboard up and the cursor in place', async ({ page }) => {
  const { text, select, expectMarkdown, expectCalm } = await open(page, { features: ['lists'], value: VALUE });
  await select('one', { cursor: true });
  await text.evaluate((element) => {
    window.blurs = 0;
    element.addEventListener('blur', () => { window.blurs += 1; });
  });
  await box(text, 'three').tap();
  await page.keyboard.type('!');
  await expectMarkdown('- [ ] one!\n- [ ] two\n- [x] three');
  expect(await page.evaluate(() => window.blurs)).toBe(0);
  await expectCalm();
});

test('a tap ticks in the view', async ({ page }) => {
  const { text, view, expectMarkdown, expectCalm } = await open(page, { features: ['lists'], value: VALUE, view: 1 });
  await box(view, 'one').tap();
  await box(view, 'three').tap();
  await expectMarkdown('- [x] one\n- [ ] two\n- [x] three');
  await expect(text).not.toBeFocused();
  await expectCalm();
});

test('a box is 40px to a finger, and the nearest one is meant', async ({ page }) => {
  const { text, view, expectMarkdown, expectCalm } = await open(page, {
    features: ['lists'], value: `above\n\n${VALUE}`, view: 1,
  });
  for (const root of [text, view]) {
    // 18px to the left of the middle and 22px to the right of it.
    const { x, y } = await middle(box(root, 'one'));
    const hits = await page.evaluate(points => points.map(([left, top]) => (
      document.elementFromPoint(left, top).getAttribute('aria-label'))),
    [[x - 17, y - 19], [x + 21, y - 19], [x - 17, y], [x + 21, y]]);
    expect(hits).toEqual(['one', 'one', 'one', 'one']);
  }
  // Inside the areas of both `two` and `three`, and closer to `two`.
  const { x, y } = await middle(box(text, 'two'));
  await page.touchscreen.tap(x, y + 10);
  await expectMarkdown('above\n\n- [ ] one\n- [x] two\n- [ ] three');
  const inView = await middle(box(view, 'two'));
  await page.touchscreen.tap(inView.x, inView.y + 10);
  await expectMarkdown(`above\n\n${VALUE}`);
  await expectCalm();
});

test('the room around a box takes none from the text', async ({ page }) => {
  const { text } = await open(page, { features: ['lists'], value: '- a\n- b\n\ntext\n\n- [ ] c\n- [ ] d' });
  const tops = await Promise.all(['a', 'b', 'c', 'd'].map(async name => (
    text.getByText(name, { exact: true }).boundingBox())));
  const [a, b, c, d] = tops;
  expect(c.x).toBe(a.x);
  expect(d.y - c.y).toBeCloseTo(b.y - a.y, 1);
});
