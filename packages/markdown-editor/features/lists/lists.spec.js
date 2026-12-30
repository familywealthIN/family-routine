const { test, expect } = require('@playwright/test');
const { MOD, open, typography } = require('../../testing/page');

const FEATURES = { features: ['lists'] };

const openLists = (page, value, options = {}) => open(page, { ...FEATURES, value, ...options });

const press = async (page, ...keys) => {
  for (const key of keys) await page.keyboard.press(key);
};

/** The keys for the start and the end of a line. On a Mac, Home only scrolls. */
const isMac = process.platform === 'darwin';
const LINE_START = isMac ? 'Meta+ArrowLeft' : 'Home';
const LINE_END = isMac ? 'Meta+ArrowRight' : 'End';

/** Right after focusing, the editor may still put the cursor back once. */
const toLineStart = page => expect(async () => {
  await page.keyboard.press(LINE_START);
  expect(await page.evaluate(() => window.harness.editor.state.selection.$from.parentOffset)).toBe(0);
}).toPass();

const box = (root, name) => root.getByRole('checkbox', { name, exact: true });

/** The grey word in the line with the cursor. */
const placeholders = text => text.locator('.is-empty').evaluateAll(lines => lines
  .map(line => line.getAttribute('data-placeholder')));

/** Every word and every box, measured from the first word of all. */
const places = root => root.evaluate((element) => {
  const found = Array.from(element.querySelectorAll('input'))
    .map(input => [input.getAttribute('aria-label'), input.getBoundingClientRect()]);
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const { currentNode: node } = walker;
    Array.from(node.data.matchAll(/\S+/g)).forEach(({ 0: word, index }) => {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      found.push([word, Array.from(range.getClientRects()).pop()]);
    });
  }
  const [, first] = found.find(([word]) => word === 'Before');
  const round = number => Math.round(number * 2) / 2;
  // Without the width: at the end of a line it differs by the kerning of the
  // space, which only the editor keeps there.
  return found.map(([name, { left, top, height }]) => [
    name, round(left - first.left), round(top - first.top), round(height),
  ].join(' '));
});

const markers = root => root.evaluate(element => Array.from(element.querySelectorAll('ul, ol'))
  .map(list => [list.tagName, getComputedStyle(list).listStyleType, list.start || null]));

test.describe('typing', () => {
  test('a whole note of lists, from the keyboard alone', async ({ page }) => {
    const { focusEnd, expectMarkdown, expectCalm } = await openLists(page, '');
    await focusEnd();
    await page.keyboard.type('- milk');
    await press(page, 'Enter');
    await page.keyboard.type('bread');
    await press(page, 'Enter', 'Tab');
    await page.keyboard.type('rye');
    await press(page, 'Enter');
    await page.keyboard.type('white');
    await expectMarkdown('- milk\n- bread\n  - rye\n  - white');

    // Out one level at a time, then out of the list.
    await press(page, 'Enter', 'Enter');
    await expectMarkdown('- milk\n- bread\n  - rye\n  - white\n-');
    await press(page, 'Enter');
    await page.keyboard.type('Steps');
    await press(page, 'Enter');
    await page.keyboard.type('3. mix');
    await press(page, 'Enter');
    await page.keyboard.type('bake');
    await press(page, 'Enter', 'Enter');
    await page.keyboard.type('[] call mum');
    await press(page, `${MOD}+Enter`, 'Enter');
    await page.keyboard.type('sleep');
    await expectMarkdown([
      '- milk\n- bread\n  - rye\n  - white', 'Steps', '3. mix\n4. bake', '- [x] call mum\n- [ ] sleep',
    ].join('\n\n'));
    await expectCalm();
  });

  for (const [typed, markdown] of [
    ['- ', '- a'], ['* ', '- a'], ['+ ', '- a'], ['1. ', '1. a'], ['7) ', '7. a'],
    ['[] ', '- [ ] a'], ['[ ] ', '- [ ] a'], ['[x] ', '- [x] a'],
    ['- [ ] ', '- [ ] a'], ['- [x] ', '- [x] a'],
  ]) {
    test(`"${typed}" starts a list, and undo gives the letters back`, async ({ page }) => {
      const { text, focusEnd, expectMarkdown, expectCalm } = await openLists(page, '');
      await focusEnd();
      await page.keyboard.type(typed);
      await expect(text.locator('li')).toHaveCount(1);
      await page.keyboard.type('a');
      await expectMarkdown(markdown);
      await press(page, 'Backspace', `${MOD}+z`, `${MOD}+z`);
      await expect(text).toContainText(typed.replace('- [', '[').trim());
      await expectCalm();
    });
  }

  test('a line typed above a list joins it, and the numbers count on', async ({ page }) => {
    const { text, select, expectMarkdown, expectCalm } = await openLists(page, 'a\n\n1. b\n2. c');
    await select('a', { cursor: true });
    await toLineStart(page);
    await page.keyboard.type('1. ');
    await expectMarkdown('1. a\n2. b\n3. c');
    await expect(text.locator('ol')).toHaveCount(1);
    await expectCalm();
  });

  test('Backspace first takes the bullet, then joins the line above', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await openLists(page, '- one\n- two');
    await select('two', { cursor: true });
    await toLineStart(page);
    await press(page, 'Backspace');
    await expectMarkdown('- one\n\ntwo');
    await press(page, 'Backspace');
    await page.keyboard.type('|');
    await expectMarkdown('- one|two');
    await expectCalm();
  });

  test('an empty item says what it is, only while the cursor is in it', async ({ page }) => {
    const { text, focusEnd, expectCalm } = await openLists(page, 'a');
    await focusEnd();
    await press(page, 'Enter');
    await page.keyboard.type('- ');
    await expect.poll(() => placeholders(text)).toEqual(['List']);
    await page.keyboard.type('b');
    await expect.poll(() => placeholders(text)).toEqual([]);
    await press(page, 'Enter');
    await page.keyboard.type('[] ');
    await expect.poll(() => placeholders(text)).toEqual(['To-do']);
    const shown = await text.locator('.is-empty')
      .evaluate(line => getComputedStyle(line, '::before').content);
    expect(shown).toBe('"To-do"');
    await press(page, 'ArrowUp');
    await expect.poll(() => placeholders(text)).toEqual([]);
    await expectCalm();
  });

  test('typing over a selection from one item into another leaves one', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await openLists(page, '- one\n- two\n  - [ ] three\n- four');
    await select('one', { cursor: true });
    await press(page, 'Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowRight');
    await page.keyboard.type('X');
    await expectMarkdown('- oneXree\n- four');
    await press(page, `${MOD}+z`);
    await expectMarkdown('- one\n- two\n  - [ ] three\n- four');
    await expectCalm();
  });
});

test.describe('Tab', () => {
  test('indents and outdents all the selected items', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await openLists(page, '- a\n- b\n- [ ] c\n- d');
    await select('b');
    await press(page, 'Shift+ArrowDown', 'Tab');
    await expectMarkdown('- a\n  - b\n  - [ ] c\n- d');
    await press(page, 'Shift+Tab');
    await expectMarkdown('- a\n- b\n- [ ] c\n- d');
    await expectCalm();
  });

  test('stays in the note in a list and moves on elsewhere', async ({ page }) => {
    const { text, select, expectMarkdown, expectCalm } = await openLists(page, 'text\n\n- a');
    await select('a');
    await press(page, 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab');
    await expect(text).toBeFocused();
    await expectMarkdown('text\n\n- a');
    await select('text');
    await press(page, 'Shift+Tab');
    await expect(text).not.toBeFocused();
    await expectCalm();
  });

  test('indents the code in an item, not the item', async ({ page }) => {
    const value = '- a\n- b\n\n  ```js\n  one\n  ```';
    const { text, select, expectMarkdown, expectCalm } = await open(page, { features: ['lists', 'code'], value });
    await select('one', { cursor: true });
    await toLineStart(page);
    await press(page, 'Tab');
    await expectMarkdown('- a\n- b\n\n  ```js\n    one\n  ```');
    await press(page, 'Shift+Tab', 'Shift+Tab');
    await expect(text).toBeFocused();
    await expectMarkdown(value);
    await press(page, LINE_END, 'Enter');
    await page.keyboard.type('- two');
    await expectMarkdown('- a\n- b\n\n  ```js\n  one\n  - two\n  ```');
    await expectCalm();
  });
});

test.describe('the box in the editor', () => {
  const VALUE = '- [ ] one **two**\n- [x] three\n  - [ ] four';

  test('is a checkbox named by its line, and its line only', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await openLists(page, VALUE);
    await expect(text.getByRole('checkbox')).toHaveCount(3);
    await expect(box(text, 'three')).toBeChecked();
    await box(text, 'one two').click();
    await expectMarkdown('- [x] one **two**\n- [x] three\n  - [ ] four');
    await box(text, 'three').click();
    await expectMarkdown('- [x] one **two**\n- [ ] three\n  - [ ] four');
    await expect(text).not.toBeFocused();
    await expectCalm();
  });

  test('leaves the cursor where it was, and undo unticks it', async ({ page }) => {
    const { text, select, expectMarkdown, expectCalm } = await openLists(page, VALUE);
    await select('three', { cursor: true });
    await box(text, 'four').click();
    await expect(text).toBeFocused();
    await page.keyboard.type('!');
    await expectMarkdown('- [ ] one **two**\n- [x] three!\n  - [x] four');
    await press(page, `${MOD}+z`, `${MOD}+z`);
    await expectMarkdown(VALUE);
    await expect(box(text, 'four')).not.toBeChecked();
    await expectCalm();
  });

  test('is ticked by a press just beside it', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await openLists(page, '- [ ] a');
    // On the right: the block handle can be on the left.
    const { x, y, width } = await box(text, 'a').boundingBox();
    await page.mouse.click(x + width + 4, y - 4);
    await expectMarkdown('- [x] a');
    await expectCalm();
  });

  test('all the selected to-dos follow the shortcut', async ({ page }) => {
    const { text, focusEnd, expectMarkdown, expectCalm } = await openLists(page, VALUE);
    await focusEnd();
    await press(page, `${MOD}+a`, `${MOD}+Enter`);
    await expectMarkdown('- [x] one **two**\n- [x] three\n  - [x] four');
    await press(page, `${MOD}+Enter`);
    await expectMarkdown('- [ ] one **two**\n- [ ] three\n  - [ ] four');
    await expect(text.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expectCalm();
  });
});

test.describe('the view', () => {
  const SOURCE = [
    '```\n- [ ] not a box\n```', '1. a\n   - [ ] nested\n   - plain\n   - [X] done', '> - [ ] quoted',
    '- \\[ \\] text',
  ].join('\n\n');

  test('changes one box in the source and nothing else', async ({ page }) => {
    const { view, expectMarkdown, expectCalm } = await open(page, { features: ['lists', 'code'], value: SOURCE, view: 1 });
    await expect(view.getByRole('checkbox')).toHaveCount(3);
    await box(view, 'nested').click();
    await expectMarkdown(SOURCE.replace('[ ] nested', '[x] nested'));
    await box(view, 'done').click();
    await box(view, 'quoted').click();
    await expectMarkdown(SOURCE.replace('[ ] nested', '[x] nested')
      .replace('[X] done', '[ ] done').replace('[ ] quoted', '[x] quoted'));
    await expectCalm();
  });

  test('is ticked from the keyboard, and the focus stays on the box', async ({ page }) => {
    const { view, expectMarkdown, expectCalm } = await openLists(page, '- [ ] a\n- [ ] b', { view: 1 });
    await box(view, 'a').focus();
    await press(page, 'Space');
    await expectMarkdown('- [x] a\n- [ ] b');
    await expect(box(view, 'a')).toBeFocused();
    await press(page, 'Space');
    await expectMarkdown('- [ ] a\n- [ ] b');
    await expect(box(view, 'a')).toBeFocused();
    await expectCalm();
  });
});

test.describe('the editor and the view', () => {
  const LONG = 'words that go on until they no longer fit on one line of this rather narrow page, and then some more';
  const VALUE = [
    'Before',
    `- ${LONG}\n  1. two\n     - [x] ${LONG}\n       - four\n       - [ ] five\n     - six\n  2. seven\n- [ ] eight\n- [x] nine\n\n  more of nine\n\n  > a quote\n- ten`,
    'Between',
    '98. a\n99. b\n100. c\n101. d',
    '- # Heading\n- > quote\n- [ ] ',
    'After',
  ].join('\n\n');

  for (const width of [1000, 390]) {
    test(`put everything in the same place, ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { text, view, expectCalm } = await openLists(page, VALUE, { view: 1, variant: 'compact' });
      await page.evaluate(() => document.fonts.ready);
      const inView = await places(view);
      expect(inView.length).toBeGreaterThan(60);
      expect(await places(text)).toEqual(inView);
      expect(await markers(text)).toEqual(await markers(view));
      await expectCalm();
    });
  }

  test('use the same type', async ({ page }) => {
    const { text, view } = await openLists(page, VALUE, { view: 1 });
    for (const element of ['ul', 'ol', 'li', 'li p', 'li li p', '.rn-md-todos', '.rn-md-todo', '.rn-md-todo p',
      '.rn-md-todo ul', '.rn-md-todo p + p', '.rn-md-todo blockquote', 'li h1', 'ul + ol', 'ul + .rn-md-todos',
      '.rn-md-todo__box:checked', '.rn-md-todo__box:checked ~ div > p']) {
      const inView = view.locator(element);
      const inText = text.locator(element);
      if (await inView.count() || await inText.count()) {
        expect(await typography(inText.first()), element).toEqual(await typography(inView.first()));
      }
    }
  });

  test('strike what is done, not what is under it', async ({ page }) => {
    const { text, view } = await openLists(page, '- [x] a\n  - [ ] b\n\n  c', { view: 1 });
    for (const root of [text, view]) {
      const line = name => root.getByText(name, { exact: true });
      await expect(line('a')).toHaveCSS('text-decoration-line', 'line-through');
      await expect(line('b')).toHaveCSS('text-decoration-line', 'none');
      await expect(line('b')).toHaveCSS('color', 'rgba(0, 0, 0, 0.82)');
      await expect(line('c')).toHaveCSS('text-decoration-line', 'none');
    }
  });
});

for (const host of ['sheet', 'dialog']) {
  test(`everything works in a ${host}, which stays open`, async ({ page }) => {
    const { text, view, focusEnd, expectMarkdown, expectCalm } = await openLists(page, '', { host, view: 1 });
    await focusEnd();
    await page.keyboard.type('[] one');
    await press(page, 'Enter', 'Tab');
    await page.keyboard.type('two');
    await expectMarkdown('- [ ] one\n  - [ ] two');
    await box(text, 'one').click();
    await expectMarkdown('- [x] one\n  - [ ] two');
    await expect(text).toBeFocused();
    await box(view, 'two').click();
    await expectMarkdown('- [x] one\n  - [x] two');
    await expect(box(text, 'two')).toBeChecked();
    await expectCalm();
  });
}
