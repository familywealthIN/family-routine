const { test, expect } = require('@playwright/test');
const { MOD, open: openPage } = require('../../testing/page');

const open = async (page, { features = ['blocks'], ...options } = {}) => {
  const editor = await openPage(page, { features, ...options });
  const { text, panel } = editor;
  const line = words => text.getByText(words, { exact: true });
  const grip = page.getByRole('button', { name: 'Block options' });
  return {
    ...editor,
    line,
    grip,
    handle: page.getByTestId('block-handle'),
    plus: page.getByRole('button', { name: 'Add a line below' }),
    dropLine: page.getByTestId('drop-line'),
    selected: text.locator('.rn-md-selected-block'),
    row: name => panel.getByRole('option', { name }),
    rows: panel.locator('.rn-md-menu__title'),
    current: panel.locator('[aria-selected="true"] .rn-md-menu__title'),
    /** Presses the grip of the block with `words`, and leaves it pressed. */
    async grab(words) {
      await line(words).hover();
      await grip.hover();
      await page.mouse.down();
    },
    /** Moves the pointer to `share` of the height of `words`, `dx` sideways. */
    async moveTo(words, { share, dx = 0 }) {
      const [target, from] = [await line(words).boundingBox(), await grip.boundingBox()];
      await page.mouse.move(from.x + from.width / 2 + dx, target.y + target.height * share, { steps: 5 });
    },
  };
};

const LISTS = ['blocks', 'lists'];
const BOXES = ['blocks', 'callout', 'toggle'];
const middle = ({ y, height }) => y + height / 2;
const many = count => Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join('\n\n');

/** Whether anything around the text scrolls sideways, or the text area at all. */
const scrolls = page => page.evaluate(() => {
  const found = [];
  const surface = document.querySelector('.markdown-editor__surface');
  if (surface.scrollHeight > surface.clientHeight) found.push('surface');
  for (let el = surface; el; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth) found.push(el.className || el.tagName);
  }
  return found;
});

test.describe('the handle', () => {
  test('shows beside the first line of the block under the pointer, inside the box', async ({ page }) => {
    const {
      line, handle, expectCalm,
    } = await open(page, { value: `# Title\n\n${'long words '.repeat(30)}end\n\nlast` });
    await expect(handle).toBeHidden();
    const before = await line('last').boundingBox();
    await line('Title').hover();
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    const title = await line('Title').boundingBox();
    const field = await page.locator('.field').boundingBox();
    expect(Math.abs(middle(box) - middle(title))).toBeLessThan(3);
    expect(box.x).toBeGreaterThanOrEqual(field.x);
    expect(box.x + box.width).toBeLessThanOrEqual(title.x);

    const long = page.locator('p').first();
    await long.hover();
    const lines = await long.boundingBox();
    expect(lines.height).toBeGreaterThan(60);
    await expect.poll(async () => Math.abs(middle(await handle.boundingBox()) - lines.y - 12)).toBeLessThan(3);

    // Nothing moved and nothing scrolls because of it.
    expect(await line('last').boundingBox()).toEqual(before);
    await line('last').hover();
    expect(await scrolls(page)).toEqual([]);
    await page.mouse.move(2, 2);
    await expect(handle).toBeHidden();
    await expectCalm();
  });

  test('leaves the cursor alone, and is gone while typing', async ({ page }) => {
    const {
      select, line, handle, grip, plus, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo' });
    await select('one', { cursor: true });
    await line('two').hover();
    await grip.hover();
    await plus.hover();
    await page.keyboard.type('!');
    await expectMarkdown('one!\n\ntwo');
    await expect(handle).toBeHidden();
    await expectCalm();
  });

  test('belongs to a block inside a quote, and stays clear of the quote\'s edge', async ({ page }) => {
    const {
      line, handle, text, grip, selected, expectCalm,
    } = await open(page, { value: '> first\n>\n> second\n\nafter' });
    const quote = await text.locator('blockquote').boundingBox();
    await line('second').hover();
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    expect(Math.abs(middle(box) - middle(await line('second').boundingBox()))).toBeLessThan(3);
    expect(box.x + box.width).toBeLessThanOrEqual(quote.x);
    await grip.click();
    await expect(selected).toHaveText(['second']);
    // The first line of a quote stands for the quote.
    await page.keyboard.press('Escape');
    await line('first').hover();
    await grip.click();
    await expect(selected).toHaveText(['firstsecond']);
    await expectCalm();
  });

  test('belongs to a single item of a list, left of its marker', async ({ page }) => {
    const {
      line, handle, grip, selected, expectCalm,
    } = await open(page, { features: LISTS, value: '- a\n- b\n  - c\n- [ ] d' });
    for (const [words, text] of [['a', 'a'], ['b', 'bc'], ['c', 'c'], ['d', 'd']]) {
      await line(words).hover();
      await expect.poll(async () => (
        Math.abs(middle(await handle.boundingBox()) - middle(await line(words).boundingBox()))
      )).toBeLessThan(3);
      const { x, width } = await handle.boundingBox();
      expect((await line(words).boundingBox()).x - x - width).toBeGreaterThan(16);
      await grip.click();
      await expect(selected).toHaveText([text]);
      await page.keyboard.press('Escape');
    }
    await expectCalm();
  });

  test('belongs to a block in a callout or a toggle', async ({ page }) => {
    const {
      line, handle, grip, selected, expectCalm,
    } = await open(page, {
      features: BOXES, value: '> [!TIP]\n> a\n>\n> b\n\n> [!toggle]+ Title\n> c',
    });
    for (const [words, text] of [['a', /^\S*\s*ab$/], ['b', 'b'], ['Title', /Title\s*c/], ['c', 'c']]) {
      await line(words).hover();
      await expect.poll(async () => (
        Math.abs(middle(await handle.boundingBox()) - middle(await line(words).boundingBox()))
      )).toBeLessThan(3);
      await grip.click();
      await expect(selected).toHaveText([text]);
      await page.keyboard.press('Escape');
    }
    await expectCalm();
  });

  test('is not in the compact editor, which has no space for it', async ({ page }) => {
    const { line, handle, text } = await open(page, { value: 'one', variant: 'compact' });
    await line('one').hover();
    await expect(handle).toHaveCount(0);
    expect(await text.evaluate(element => getComputedStyle(element).paddingLeft)).toBe('10px');
  });

  test('follows a long document as it scrolls in a sheet', async ({ page }) => {
    const {
      line, handle, expectCalm,
    } = await open(page, { value: many(60), host: 'sheet' });
    await line('Line 5').hover();
    await expect(handle).toBeVisible();
    await page.mouse.wheel(0, 900);
    await expect(line('Line 40')).toBeInViewport();
    await line('Line 40').hover();
    await expect.poll(async () => (
      Math.abs(middle(await handle.boundingBox()) - middle(await line('Line 40').boundingBox()))
    )).toBeLessThan(3);
    expect(await scrolls(page)).toEqual([]);
    await expectCalm();
  });
});

test.describe('the plus', () => {
  test('adds a line below, with Alt above, and uses one that is empty', async ({ page }) => {
    const {
      line, plus, text, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo' });
    await page.evaluate(() => {
      window.asked = 0;
      window.harness.editor.on('openBlocks', () => { window.asked += 1; });
    });
    await line('one').hover();
    await plus.click();
    await expect(text).toBeFocused();
    await page.keyboard.type('below');
    await expectMarkdown('one\n\nbelow\n\ntwo');
    await line('one').hover();
    await plus.click({ modifiers: ['Alt'] });
    await page.keyboard.type('above');
    await expectMarkdown('above\n\none\n\nbelow\n\ntwo');
    await line('two').hover();
    await plus.click();
    await expect(text.locator('p')).toHaveCount(5);
    await text.locator('p').last().hover();
    await plus.click();
    await expect(text.locator('p')).toHaveCount(5);
    expect(await page.evaluate(() => window.asked)).toBe(4);
    await expectCalm();
  });

  test('opens the list of blocks there', async ({ page }) => {
    const {
      line, plus, panel, row, expectMarkdown, expectCalm,
    } = await open(page, { features: ['blocks', 'slash'], value: 'one\n\ntwo', host: 'dialog' });
    await line('one').hover();
    await plus.click();
    await expect(panel).toBeVisible();
    await row('Heading 2').click();
    await page.keyboard.type('New');
    await expectMarkdown('one\n\n## New\n\ntwo');
    await expectCalm();
  });
});

test.describe('the menu', () => {
  test('opens from the grip and closes from it, with the block selected', async ({ page }) => {
    const {
      line, grip, panel, selected, text, expectCalm,
    } = await open(page, { value: 'one\n\ntwo\n\nthree' });
    await line('two').hover();
    await grip.click();
    await expect(panel).toBeVisible();
    await expect(selected).toHaveText(['two']);
    await expect(panel.getByRole('combobox')).toBeFocused();
    await grip.click();
    await expect(panel).toHaveCount(0);
    await expect(text).toBeFocused();
    await expect(selected).toHaveText(['two']);
    await expectCalm();
  });

  for (const host of ['sheet', 'dialog']) {
    test(`takes keys, filters and gives the ${host} its Escape back`, async ({ page }) => {
      const {
        select, panel, rows, current, text, expectMarkdown, expectCalm,
      } = await open(page, { value: 'one\n\ntwo', host });
      await select('one', { cursor: true });
      await page.keyboard.press(`${MOD}+/`);
      await expect(panel.getByRole('combobox')).toBeFocused();
      await expect(rows).toHaveText(['Turn into', 'Add below', 'Duplicate', 'Copy as markdown', 'Move up', 'Move down', 'Delete']);
      await page.keyboard.type('dup');
      await expect(rows).toHaveText(['Duplicate']);
      await page.keyboard.press('Enter');
      await expect(panel).toHaveCount(0);
      await expectMarkdown('one\n\none\n\ntwo');
      // Asked for from the text, so that is where typing goes on.
      await expect(text).toBeFocused();
      await page.keyboard.type('!');
      await expectMarkdown('one\n\none!\n\ntwo');

      await page.keyboard.press(`${MOD}+/`);
      await expect(current).toHaveText('Turn into');
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(text).toBeFocused();
      await expectCalm();
    });
  }

  test('turns a block into another kind, by its page and by typing', async ({ page }) => {
    const {
      line, grip, row, rows, current, panel, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo', alone: true });
    await line('one').hover();
    await grip.click();
    await row('Turn into').click();
    await expect(rows).toHaveText(['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote']);
    await page.keyboard.press('Backspace');
    await expect(current).toHaveText('Turn into');
    await page.keyboard.press('ArrowRight');
    await row('Heading 1').click();
    await expect(panel).toHaveCount(0);
    await expectMarkdown('# one\n\ntwo');
    await line('two').hover();
    await grip.click();
    await page.keyboard.type('quo');
    await expect(current).toHaveText('Quote');
    await page.keyboard.press('Enter');
    await expectMarkdown('# one\n\n> two');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('# one\n\ntwo');
    await expectCalm();
  });

  test('moves and deletes, and its shortcuts work while it is open', async ({ page }) => {
    const {
      line, grip, row, selected, panel, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo\n\nthree' });
    await line('one').hover();
    await grip.click();
    await expect(row('Move up')).toBeDisabled();
    await row('Move down').click();
    await expectMarkdown('two\n\none\n\nthree');
    await expect(selected).toHaveText(['one']);
    await line('one').hover();
    await grip.click();
    await expect(panel).toBeVisible();
    await page.keyboard.press(`${MOD}+Shift+ArrowDown`);
    await expectMarkdown('two\n\nthree\n\none');
    await line('two').hover();
    await grip.click();
    await row('Delete').click();
    await expectMarkdown('three\n\none');
    await expect(panel).toHaveCount(0);
    await expectCalm();
  });

  test('copies as markdown and says so', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: (text) => { window.copied = text; return Promise.resolve(); } },
      });
    });
    const {
      line, grip, row, panel, expectCalm,
    } = await open(page, { value: 'one\n\n## Two **bold**\n\nthree' });
    await line('bold').hover();
    await grip.click();
    await row('Copy as markdown').click();
    await expect(row('Copied')).toBeVisible();
    expect(await page.evaluate(() => window.copied)).toBe('## Two **bold**');
    await expect(panel).toHaveCount(0);
    await expectCalm();
  });

  test('closes by a press elsewhere, which puts the cursor there', async ({ page }) => {
    const {
      line, grip, panel, selected, expectMarkdown, expectCalm,
    } = await open(page, { value: `one\n\n${many(14)}`, host: 'dialog' });
    await line('one').hover();
    await grip.click();
    await expect(panel).toBeVisible();
    await line('Line 14').click();
    await expect(panel).toHaveCount(0);
    await expect(selected).toHaveCount(0);
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expectMarkdown(`one\n\n${many(14)}!`);
    await expectCalm();
  });
});

test.describe('dragging', () => {
  test('moves the block to the line that shows, and undoes in one step', async ({ page }) => {
    const {
      grab, moveTo, dropLine, selected, line, panel, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\n**two**\n\nthree\n\nfour', host: 'dialog' });
    await grab('one');
    await moveTo('three', { share: 0.9 });
    await expect(dropLine).toBeVisible();
    const [mark, above, below] = [
      await dropLine.boundingBox(), await line('three').boundingBox(), await line('four').boundingBox(),
    ];
    expect(middle(mark)).toBeGreaterThanOrEqual(above.y + above.height - 1);
    expect(middle(mark)).toBeLessThanOrEqual(below.y + 1);
    await page.mouse.up();
    await expect(dropLine).toHaveCount(0);
    await expectMarkdown('**two**\n\nthree\n\none\n\nfour');
    await expect(selected).toHaveText(['one']);
    // It was a drag, not a click.
    await expect(panel).toHaveCount(0);
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('one\n\n**two**\n\nthree\n\nfour');
    await expectCalm();
  });

  test('shows no line where nothing would change, and Escape calls it off', async ({ page }) => {
    const {
      grab, moveTo, dropLine, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo\n\nthree', host: 'sheet' });
    await grab('two');
    await moveTo('two', { share: 1 });
    await moveTo('one', { share: 0.9 });
    await expect(page.locator('.rn-md-ghost')).toBeVisible();
    await expect(dropLine).toHaveCount(0);
    await moveTo('one', { share: 0.1 });
    await expect(dropLine).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dropLine).toHaveCount(0);
    await expect(page.locator('.rn-md-ghost')).toHaveCount(0);
    await page.mouse.up();
    await expectMarkdown('one\n\ntwo\n\nthree');
    await expectCalm();
  });

  test('takes all the selected blocks along', async ({ page }) => {
    const {
      select, grab, moveTo, selected, expectMarkdown, expectCalm,
    } = await open(page, { value: '# one\n\ntwo\n\nthree\n\nfour' });
    await select('one', { cursor: true });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(selected).toHaveText(['one', 'two']);
    await grab('two');
    await moveTo('four', { share: 0.95 });
    await page.mouse.up();
    await expectMarkdown('three\n\nfour\n\n# one\n\ntwo');
    await expect(selected).toHaveText(['one', 'two']);
    await expectCalm();
  });

  test('goes into a quote and out of it', async ({ page }) => {
    const {
      grab, moveTo, expectMarkdown, expectCalm,
    } = await open(page, { value: '> a\n>\n> b\n\none\n\ntwo' });
    await grab('two');
    await moveTo('b', { share: 0.1 });
    await page.mouse.up();
    await expectMarkdown('> a\n>\n> two\n>\n> b\n\none');
    await grab('b');
    await moveTo('one', { share: 0.9 });
    await page.mouse.up();
    await expectMarkdown('> a\n>\n> two\n\none\n\nb');
    await expectCalm();
  });

  test('sideways enters a quote that has only its first line', async ({ page }) => {
    const {
      grab, moveTo, expectMarkdown, expectCalm,
    } = await open(page, { value: '> a\n\none\n\ntwo' });
    await grab('two');
    await moveTo('a', { share: 0.9 });
    await page.mouse.up();
    await expectMarkdown('> a\n\ntwo\n\none');
    await grab('two');
    await moveTo('a', { share: 0.9, dx: 60 });
    await page.mouse.up();
    await expectMarkdown('> a\n>\n> two\n\none');
    await expectCalm();
  });

  test('an item goes out of its list with what is under it, and into another item', async ({ page }) => {
    const {
      grab, moveTo, selected, expectMarkdown, expectCalm,
    } = await open(page, { features: LISTS, value: '- a\n- b\n  - c\n- d\n\none' });
    await grab('b');
    await moveTo('one', { share: 0.9 });
    await page.mouse.up();
    await expectMarkdown('- a\n- d\n\none\n\n- b\n  - c');
    await expect(selected).toHaveText(['bc']);
    await grab('d');
    await moveTo('b', { share: 0.9 });
    await page.mouse.up();
    await expectMarkdown('- a\n\none\n\n- b\n  - d\n  - c');
    await grab('b');
    await moveTo('a', { share: 0.9, dx: 60 });
    await page.mouse.up();
    await expectMarkdown('- a\n  - b\n    - d\n    - c\n\none');
    await grab('one');
    await moveTo('a', { share: 0.1 });
    await page.mouse.up();
    await expectMarkdown('one\n\n- a\n  - b\n    - d\n    - c');
    await expectCalm();
  });

  test('a block goes from a callout into a toggle, and back by undo', async ({ page }) => {
    const value = '> [!TIP]\n> a\n>\n> b\n\n> [!toggle]+ Title\n> c\n\nlast';
    const {
      grab, moveTo, expectMarkdown, expectCalm,
    } = await open(page, { features: BOXES, value });
    await grab('b');
    await moveTo('c', { share: 0.1, dx: 20 });
    await page.mouse.up();
    await expectMarkdown('> [!TIP]\n> a\n\n> [!toggle]+ Title\n> b\n>\n> c\n\nlast');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown(value);
    await expectCalm();
  });

  for (const host of ['page', 'sheet']) {
    test(`scrolls the ${host} at its edge`, async ({ page }) => {
      const {
        grab, line, dropLine, expectMarkdown, expectCalm,
      } = await open(page, { value: many(60), host });
      const box = host === 'page' ? null : await page.locator('.sheet__panel').boundingBox();
      const bottom = box ? box.y + box.height : page.viewportSize().height;
      await grab('Line 1');
      await page.mouse.move(300, bottom - 60, { steps: 4 });
      await page.mouse.move(300, bottom - 4);
      await expect(line('Line 60')).toBeInViewport();
      const last = await line('Line 60').boundingBox();
      await page.mouse.move(300, last.y + last.height - 2);
      await expect(dropLine).toBeVisible();
      await page.mouse.up();
      await expectMarkdown(`${many(60).replace('Line 1\n\n', '')}\n\nLine 1`);
      await expectCalm();
    });
  }
});

test.describe('the keyboard', () => {
  for (const host of ['sheet', 'dialog']) {
    test(`the first Escape selects the block, the second one closes the ${host}`, async ({ page }) => {
      const {
        select, selected, expectMarkdown, expectCalm,
      } = await open(page, { value: 'one\n\ntwo', host });
      await select('two', { cursor: true });
      await page.keyboard.press('Escape');
      await expect(selected).toHaveText(['two']);
      await expectCalm();
      // Back in the text, Escape is the block's again.
      await page.keyboard.type('!');
      await expectMarkdown('one\n\ntwo!');
      await expect(selected).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expectCalm();
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => window.harness.closed)).toBe(1);
    });
  }

  test('in the compact editor the first Escape closes', async ({ page }) => {
    const { select, selected } = await open(page, { value: 'one', variant: 'compact', host: 'sheet' });
    await select('one', { cursor: true });
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.harness.closed)).toBe(1);
    await expect(selected).toHaveCount(0);
  });

  test('selects, extends, moves, duplicates, removes, and undoes each', async ({ page }) => {
    const {
      select, selected, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo\n\nthree\n\nfour' });
    await select('one', { cursor: true });
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(selected).toHaveText(['two', 'three']);
    await page.keyboard.press(`${MOD}+Shift+ArrowUp`);
    await expectMarkdown('two\n\nthree\n\none\n\nfour');
    await page.keyboard.press(`${MOD}+d`);
    await expectMarkdown('two\n\nthree\n\ntwo\n\nthree\n\none\n\nfour');
    await expect(selected).toHaveText(['two', 'three']);
    await page.keyboard.press('Backspace');
    await expectMarkdown('two\n\nthree\n\none\n\nfour');
    await page.keyboard.type('!');
    await expectMarkdown('two\n\nthree!\n\none\n\nfour');
    for (const markdown of [
      'two\n\nthree\n\none\n\nfour',
      'two\n\nthree\n\ntwo\n\nthree\n\none\n\nfour',
      'two\n\nthree\n\none\n\nfour',
      'one\n\ntwo\n\nthree\n\nfour',
    ]) {
      await page.keyboard.press(`${MOD}+z`);
      await expectMarkdown(markdown);
    }
    await expectCalm();
  });

  test('moves an item with what is under it, and Tab nests a selected one', async ({ page }) => {
    const {
      select, selected, expectMarkdown, expectCalm,
    } = await open(page, { features: LISTS, value: '- [ ] a\n- [x] b\n  - [ ] c\n\nend' });
    await select('b', { cursor: true });
    await page.keyboard.press(`${MOD}+Shift+ArrowUp`);
    await expectMarkdown('- [x] b\n  - [ ] c\n- [ ] a\n\nend');
    await page.keyboard.type('!');
    await expectMarkdown('- [x] b!\n  - [ ] c\n- [ ] a\n\nend');
    await page.keyboard.press(`${MOD}+Shift+ArrowDown`);
    await page.keyboard.press(`${MOD}+Shift+ArrowDown`);
    await expectMarkdown('- [ ] a\n\nend\n\n- [x] b!\n  - [ ] c');
    await select('c', { cursor: true });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+Tab');
    await expectMarkdown('- [ ] a\n\nend\n\n- [x] b!\n- [ ] c');
    await page.keyboard.press('Tab');
    await expectMarkdown('- [ ] a\n\nend\n\n- [x] b!\n  - [ ] c');
    await expect(selected).toHaveText(['c']);
    await expectCalm();
  });

  test('Tab nests several selected items, and never takes the focus from a list', async ({ page }) => {
    const {
      text, select, selected, expectMarkdown, expectCalm,
    } = await open(page, { features: LISTS, value: '- a\n- b\n- c' });
    await select('b', { cursor: true });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Tab');
    await expectMarkdown('- a\n  - b\n  - c');
    await expect(selected).toHaveText(['b', 'c']);
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('- a\n- b\n- c');
    // The first item has nothing to go under.
    await select('a', { cursor: true });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(text).toBeFocused();
    await expect(selected).toHaveText(['a']);
    await expectMarkdown('- a\n- b\n- c');
    await expectCalm();
  });

  test('the arrows pass over what a closed toggle hides', async ({ page }) => {
    const {
      select, selected, expectCalm,
    } = await open(page, {
      features: BOXES, value: 'one\n\n> [!toggle]- Shut\n> x\n\n> [!toggle]+ Open\n> y\n\nend',
    });
    await select('one', { cursor: true });
    await page.keyboard.press('Escape');
    for (const text of [/Shut/, /Open/, 'y', 'end']) {
      await page.keyboard.press('ArrowDown');
      await expect(selected).toHaveText([text]);
    }
    for (const text of ['y', /Open/, /Shut/, 'one']) {
      await page.keyboard.press('ArrowUp');
      await expect(selected).toHaveText([text]);
    }
    await expectCalm();
  });

  test('keeps the selected block in sight in a long document', async ({ page }) => {
    const {
      select, selected, line, expectCalm,
    } = await open(page, { value: many(60), host: 'sheet' });
    await select('Line 1', { cursor: true });
    await page.keyboard.press('Escape');
    for (let i = 0; i < 40; i += 1) await page.keyboard.press('ArrowDown');
    await expect(selected).toHaveText(['Line 41']);
    await expect(line('Line 41')).toBeInViewport({ ratio: 1 });
    await expectCalm();
  });

  test('a click ends the block selection, with Shift it extends it', async ({ page }) => {
    const {
      select, selected, line, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo\n\nthree' });
    await select('one', { cursor: true });
    await page.keyboard.press('Escape');
    await line('three').click({ modifiers: ['Shift'] });
    await expect(selected).toHaveText(['one', 'two', 'three']);
    await line('two').click();
    await expect(selected).toHaveCount(0);
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expectMarkdown('one\n\ntwo!\n\nthree');
    await expectCalm();
  });

  test('Mod-a takes the block first, then everything', async ({ page }) => {
    const {
      select, expectMarkdown, expectCalm,
    } = await open(page, { value: 'one\n\ntwo\n\nthree' });
    const words = () => page.evaluate(() => String(window.getSelection()).trim());
    await select('two', { cursor: true });
    await page.keyboard.press(`${MOD}+a`);
    await expect.poll(words).toBe('two');
    await page.keyboard.press(`${MOD}+a`);
    await expect.poll(words).toMatch(/^one\s+two\s+three$/);
    await page.keyboard.type('new');
    await expectMarkdown('new');
    await expectCalm();
  });

  test('copying and pasting selected blocks puts a copy below', async ({ page }) => {
    const {
      select, selected, expectMarkdown, expectCalm,
    } = await open(page, { value: '# one\n\ntwo\n\nthree' });
    await select('one', { cursor: true });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press(`${MOD}+c`);
    await page.keyboard.press('ArrowDown');
    await expect(selected).toHaveText(['three']);
    await page.keyboard.press(`${MOD}+v`);
    await expectMarkdown('# one\n\ntwo\n\nthree\n\n# one\n\ntwo');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('# one\n\ntwo\n\nthree');
    await page.keyboard.press(`${MOD}+x`);
    await expectMarkdown('# one\n\ntwo');
    await expectCalm();
  });
});
