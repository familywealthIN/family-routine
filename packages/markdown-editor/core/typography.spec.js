/**
 * Edit and Preview must be the same text in the same type. Every element is
 * compared by computed style, in the same browser, side by side.
 */
const { test, expect } = require('@playwright/test');
const { open, typography } = require('../testing/page');

const VALUE = [
  '# Heading one', '## Heading two', '### Heading three', '#### Heading four',
  'Plain with **bold**, *italic*, ~~struck~~, ++under++, ==marked==, `code`, H~2~O, x^2^ and [a link](https://example.com).',
  'two\nlines', '> A quote\n>\n> in two parts', '---', 'After an empty line\n\n\n\nlast',
].join('\n\n');

const ELEMENTS = ['h1', 'h2', 'h3', 'h4', 'p', 'strong', 'em', 's', 'u, ins', 'mark', 'code', 'sub', 'sup', 'a', 'blockquote', 'blockquote p', 'hr'];

test('every element has the preview\'s font, size and spacing', async ({ page }) => {
  const { text, view, expectCalm } = await open(page, { features: [], view: 1, value: VALUE });
  for (const element of ELEMENTS) {
    const inEditor = await typography(text.locator(element).first());
    const inView = await typography(view.locator(element).first());
    expect(inEditor, element).toEqual(inView);
  }
  await expectCalm();
});

test('the text takes the same space on the page', async ({ page }) => {
  const { text, view } = await open(page, { features: [], view: 1, value: VALUE });
  await page.evaluate(() => document.fonts.ready);
  const tops = locator => locator.evaluate(root => Array.from(root.children)
    .map(child => Math.round(child.getBoundingClientRect().top - root.getBoundingClientRect().top)));
  expect(await tops(text)).toEqual(await tops(view));
});

test('lines break at the same words, whatever the width', async ({ page }) => {
  const value = 'five words that go on and on until they no longer fit on the first line of a narrow page, then some more';
  const { text, view } = await open(page, {
    features: [], view: 1, value, variant: 'compact',
  });
  await page.evaluate(() => document.fonts.ready);
  const lastWords = root => root.locator('p').evaluate((element) => {
    const { firstChild: node } = element;
    const tops = Array.from(node.data.matchAll(/\S+/g)).map(({ 0: word, index }) => {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      return [word, Array.from(range.getClientRects()).pop().top];
    });
    return tops.filter(([, top], i) => tops[i + 1] && tops[i + 1][1] > top + 5).map(([word]) => word);
  });
  // Every few pixels: the difference this found was one space wide.
  for (let width = 400; width < 440; width += 3) {
    await page.setViewportSize({ width, height: 600 });
    const inView = await lastWords(view);
    expect(inView.length).toBeGreaterThan(0);
    expect(await lastWords(text), `${width} wide`).toEqual(inView);
  }
});

test('is Plus Jakarta Sans at 15px whatever the page around it uses', async ({ page }) => {
  const { text } = await open(page, { features: [], value: 'Hello' });
  const style = await typography(text.locator('p'));
  expect(style.fontFamily).toContain('Plus Jakarta Sans');
  expect(style.fontSize).toBe('15px');
  expect(style.lineHeight).toBe('24px');
});
