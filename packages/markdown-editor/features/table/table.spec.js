const { test, expect } = require('@playwright/test');
const { MOD, open: openPage, typography } = require('../../testing/page');

const TABLE = '| a | b |\n| --- | --- |\n| c | d |\n| e | f |';
const markdown = (...rows) => {
  const line = cells => `| ${cells.join(' | ')} |`;
  return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n');
};
const WIDE = markdown(...['Head', 'Body'].map(word => (
  Array.from({ length: 12 }, (_, index) => `${word} number ${index}`)
)));

const open = async (page, { features = ['table'], value = TABLE, ...options } = {}) => {
  const editor = await openPage(page, { features, value, ...options });
  const { text } = editor;
  const menu = page.getByTestId('table-menu');
  const button = name => page.getByRole('button', { name, exact: true });
  const cell = words => text.locator('th, td').filter({ hasText: new RegExp(`^${words}$`) });
  return {
    ...editor,
    menu,
    button,
    cell,
    box: text.locator('.rn-md-table'),
    item: name => menu.getByRole('option', { name, exact: true }),
    selected: text.locator('.selectedCell'),
    /** Opens the menu of the row or column of the cell with `words`. */
    async openMenu(kind, words) {
      await cell(words).hover();
      await button(kind === 'row' ? 'Row options' : 'Column options').click();
      await expect(menu).toBeVisible();
    },
  };
};

const undo = page => page.keyboard.press(`${MOD}+z`);

const scrollsSideways = page => page.evaluate(() => (
  [document.scrollingElement, ...document.querySelectorAll('.sheet__panel, .v-dialog, .markdown-editor, .markdown-editor__surface')]
    .some(element => element.scrollWidth > element.clientWidth)
));

test.describe('with the pointer', () => {
  test('the bars at the end add a row and a column, with the cursor in it', async ({ page }) => {
    const {
      button, cell, expectMarkdown, expectCalm,
    } = await open(page);
    await cell('c').hover();
    await expect(button('Add a row')).toHaveCount(0);
    await cell('e').hover();
    await button('Add a row').click();
    await page.keyboard.type('new');
    await expectMarkdown('| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n| new |  |');
    await undo(page);
    await undo(page);
    await expectMarkdown(TABLE);

    await cell('d').hover();
    await button('Add a column').click();
    await page.keyboard.type('new');
    await expectMarkdown('| a | b | new |\n| --- | --- | --- |\n| c | d |  |\n| e | f |  |');
    await undo(page);
    await undo(page);
    await expectMarkdown(TABLE);
    await expectCalm();
  });

  const ROW = [
    ['Insert above', [['a', 'b'], ['', ''], ['c', 'd'], ['e', 'f']]],
    ['Insert below', [['a', 'b'], ['c', 'd'], ['', ''], ['e', 'f']]],
    ['Move down', [['a', 'b'], ['e', 'f'], ['c', 'd']]],
    ['Duplicate', [['a', 'b'], ['c', 'd'], ['c', 'd'], ['e', 'f']]],
    ['Clear', [['a', 'b'], ['', ''], ['e', 'f']]],
    ['Delete row', [['a', 'b'], ['e', 'f']]],
  ];
  const COLUMN = [
    ['Insert left', [['', 'a', 'b'], ['', 'c', 'd'], ['', 'e', 'f']]],
    ['Insert right', [['a', '', 'b'], ['c', '', 'd'], ['e', '', 'f']]],
    ['Move right', [['b', 'a'], ['d', 'c'], ['f', 'e']]],
    ['Duplicate', [['a', 'a', 'b'], ['c', 'c', 'd'], ['e', 'e', 'f']]],
    ['Clear', [['', 'b'], ['', 'd'], ['', 'f']]],
    ['Delete column', [['b'], ['d'], ['f']]],
  ];
  [['row', ROW], ['column', COLUMN]].forEach(([kind, items]) => {
    test(`every item of the ${kind} menu, each with its undo`, async ({ page }) => {
      const {
        openMenu, item, menu, expectMarkdown, expectCalm,
      } = await open(page);
      for (const [name, rows] of items) {
        await openMenu(kind, 'c');
        await item(name).click();
        await expect(menu).toBeHidden();
        await expectMarkdown(markdown(...rows));
        await undo(page);
        await expectMarkdown(TABLE);
      }
      await openMenu(kind, 'c');
      await item('Delete table').click();
      await expectMarkdown('');
      await undo(page);
      await expectMarkdown(TABLE);
      await expectCalm();
    });
  });

  test('a column is aligned, and says how it is', async ({ page }) => {
    const {
      openMenu, item, menu, cell, expectMarkdown, expectCalm,
    } = await open(page);
    const checked = menu.locator('[data-item]:has(.rn-md-menu__check)');
    await openMenu('column', 'c');
    await expect(checked).toHaveAttribute('data-item', 'align-left');
    await item('Align center').click();
    await expectMarkdown(TABLE.replace('---', ':---:'));
    await expect(cell('e')).toHaveCSS('text-align', 'center');
    await openMenu('column', 'c');
    await expect(checked).toHaveAttribute('data-item', 'align-center');
    await item('Align right').click();
    await expectMarkdown(TABLE.replace('---', '---:'));
    await openMenu('column', 'c');
    await item('Align left').click();
    await expectMarkdown(TABLE);
    await expectCalm();
  });

  test('the header stays on top, and the next row takes its place when it goes', async ({ page }) => {
    const {
      openMenu, item, expectMarkdown, text,
    } = await open(page);
    await openMenu('row', 'a');
    await expect(item('Move up')).toBeDisabled();
    await expect(item('Move down')).toBeDisabled();
    await item('Delete row').click();
    await expectMarkdown('| c | d |\n| --- | --- |\n| e | f |');
    await expect(text.locator('th')).toHaveText(['c', 'd']);
  });

  test('the handles follow the pointer, and are out of the way of typing', async ({ page }) => {
    const { button, cell, expectCalm } = await open(page);
    await cell('d').hover();
    const middle = async (locator) => {
      const { x, y, width, height } = await locator.boundingBox();
      return [x + width / 2, y + height / 2];
    };
    const [x, y] = await middle(cell('d'));
    await expect.poll(async () => Math.abs((await middle(button('Column options')))[0] - x)).toBeLessThan(2);
    await expect.poll(async () => Math.abs((await middle(button('Row options')))[1] - y)).toBeLessThan(2);
    await cell('d').click();
    await page.keyboard.type('x');
    await expect(button('Row options')).toHaveCount(0);
    await cell('e').hover();
    await expect(button('Row options')).toHaveCount(1);
    await page.locator('#before').hover();
    await expect(button('Row options')).toHaveCount(0);
    await expectCalm();
  });
});

test.describe('the menu', () => {
  ['sheet', 'dialog'].forEach((host) => {
    test(`Escape and a press outside close it and leave the ${host} open`, async ({ page }) => {
      const {
        openMenu, menu, text, item, expectMarkdown, expectCalm,
      } = await open(page, { host });
      await openMenu('row', 'c');
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await openMenu('column', 'd');
      await text.click({ position: { x: 5, y: 5 }, force: true });
      await expect(menu).toBeHidden();
      await openMenu('column', 'd');
      const panel = await menu.boundingBox();
      const { width, height } = page.viewportSize();
      expect(panel.x).toBeGreaterThanOrEqual(0);
      expect(panel.y).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.width).toBeLessThanOrEqual(width);
      expect(panel.y + panel.height).toBeLessThanOrEqual(height);
      await item('Delete column').click();
      await expectMarkdown('| a |\n| --- |\n| c |\n| e |');
      await expect(text).toBeFocused();
      await expectCalm();
    });
  });

  test('works with the keyboard, and any other key goes on writing', async ({ page }) => {
    const {
      openMenu, menu, select, expectMarkdown, expectCalm,
    } = await open(page);
    await select('c', { cursor: true });
    await openMenu('row', 'c');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await expectMarkdown(markdown(['a', 'b'], ['c', 'd'], ['', ''], ['e', 'f']));
    await undo(page);
    await select('c', { cursor: true });
    await openMenu('row', 'c');
    await page.keyboard.type('x');
    await expect(menu).toBeHidden();
    await expectMarkdown(markdown(['a', 'b'], ['cx', 'd'], ['e', 'f']));
    await expectCalm();
  });
});

test.describe('keys', () => {
  test('a table is filled in from the first cell to the text below', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await open(page, { value: '' });
    await text.click();
    await page.keyboard.type('|Name|Age|');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Ann');
    await page.keyboard.press('Tab');
    await page.keyboard.type('5');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Bo');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('Li');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('After');
    await expectMarkdown('| Name | Age |\n| --- | --- |\n| Ann | 5 |\n| Bo<br>Li |  |\n\nAfter');
    await expectCalm();
  });

  test('the arrows reach a line before a table at the top and after one at the end', async ({ page }) => {
    const {
      cell, box, expectMarkdown, expectCalm,
    } = await open(page);
    await cell('a').click();
    const { y } = await box.boundingBox();
    await page.keyboard.press('ArrowUp');
    // The page does not jump for the cursor.
    expect((await box.boundingBox()).y).toBe(y);
    await page.keyboard.type('Before');
    await expectMarkdown(`Before\n\n${TABLE}`);
    await cell('f').click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('After');
    await expectMarkdown(`Before\n\n${TABLE}\n\nAfter`);
    await expectCalm();
  });

  test('up and down go by row, left and right by cell', async ({ page }) => {
    const { select, expectMarkdown } = await open(page, { value: `One\n\n${TABLE}\n\nTwo` });
    await select('d', { cursor: true });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('1');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.type('2');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('3');
    await expectMarkdown(`One\n\n${markdown(['a', 'b2'], ['3c', 'd'], ['e', 'f1'])}\n\nTwo`);
  });

  test('Backspace takes an empty row, then a table that is selected', async ({ page }) => {
    const { cell, expectMarkdown, expectCalm } = await open(page, { value: `One\n\n${TABLE}` });
    await cell('f').click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Backspace');
    await expectMarkdown(`One\n\n${TABLE}`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press('Backspace');
    await expectMarkdown('One');
    await undo(page);
    await expectMarkdown(`One\n\n${TABLE}`);
    await expectCalm();
  });
});

test.describe('several cells', () => {
  test('are selected by dragging, and emptied or written over', async ({ page }) => {
    const {
      cell, selected, expectMarkdown, expectCalm,
    } = await open(page);
    const drag = async (from, to) => {
      await cell(from).hover();
      await page.mouse.down();
      await cell(to).hover();
      await page.mouse.up();
    };
    await drag('c', 'f');
    await expect(selected).toHaveCount(4);
    await page.keyboard.press('Backspace');
    await expectMarkdown(markdown(['a', 'b'], ['', ''], ['', '']));
    await undo(page);
    await expectMarkdown(TABLE);
    await drag('d', 'f');
    await expect(selected).toHaveCount(2);
    await page.keyboard.type('new');
    await expectMarkdown(markdown(['a', 'b'], ['c', 'new'], ['e', '']));
    await expectCalm();
  });

  ['table', 'table,blocks'].forEach((features) => {
    test(`are selected with Shift and the arrows, up to the edge (${features})`, async ({ page }) => {
      const {
        select, selected, expectMarkdown, expectCalm,
      } = await open(page, { features: features.split(','), host: 'sheet' });
      await select('c', { cursor: true });
      for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowRight');
      await expect(selected).toHaveText(['c', 'd']);
      for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowDown');
      await expect(selected).toHaveText(['c', 'd', 'e', 'f']);
      await page.keyboard.press('Escape');
      await expect(selected).toHaveCount(0);
      await page.keyboard.type('!');
      await expectMarkdown(TABLE.replace('f', 'f!'));
      await expectCalm();
    });
  });

  test('are cut and pasted in another place, and make the table larger', async ({ page }) => {
    const {
      cell, select, selected, expectMarkdown, expectCalm,
    } = await open(page);
    await select('c', { cursor: true });
    await page.keyboard.press('Shift+ArrowRight');
    await expect(selected).toHaveCount(2);
    await page.keyboard.press(`${MOD}+x`);
    await expectMarkdown(markdown(['a', 'b'], ['', ''], ['e', 'f']));
    await cell('f').click();
    await page.keyboard.press(`${MOD}+v`);
    await expectMarkdown('| a | b |  |\n| --- | --- | --- |\n|  |  |  |\n| e | c | d |');
    await undo(page);
    await expectMarkdown(markdown(['a', 'b'], ['', ''], ['e', 'f']));
    await expectCalm();
  });

  ['ArrowDown', 'ArrowUp'].forEach((key) => {
    test(`a selection from the text takes all of the table with ${key}`, async ({ page }) => {
      const { select, expectMarkdown, expectCalm } = await open(page, { value: `One\n\n${TABLE}\n\nTwo` });
      const selected = () => page.evaluate(() => {
        const { doc, selection } = window.harness.editor.state;
        return doc.textBetween(selection.from, selection.to, '/');
      });
      await select(key === 'ArrowDown' ? 'One' : 'Two', { cursor: true });
      await page.keyboard.press(`Shift+${key}`);
      await expect.poll(selected).not.toBe('');
      await page.keyboard.press(`Shift+${key}`);
      await expect.poll(selected).toContain('/a/b/c/d/e/f/');
      await page.keyboard.press('Backspace');
      await expect.poll(selected).toBe('');
      await undo(page);
      await expectMarkdown(`One\n\n${TABLE}\n\nTwo`);
      await expectCalm();
    });
  });

  test('a table at the top goes when it is cut with the text below it', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await open(page, { value: `${TABLE}\n\nTwo\n\nThree` });
    await select('Two', { cursor: true });
    await page.keyboard.press('Shift+ArrowUp');
    await expect.poll(() => page.evaluate(() => window.harness.editor.state.selection.empty)).toBe(false);
    await page.keyboard.press('Shift+ArrowUp');
    await expect.poll(() => page.evaluate(() => window.harness.editor.state.selection.from)).toBe(4);
    await page.keyboard.press(`${MOD}+x`);
    await page.keyboard.type('One');
    await expectMarkdown('One\n\nThree');
    await expectCalm();
  });

  test('come from a spreadsheet and go back to one', async ({ page }) => {
    const {
      text, cell, selected, expectMarkdown, expectCalm,
    } = await open(page, { value: '' });
    const send = (name, data) => page.evaluate(([type, values]) => {
      const clipboardData = new DataTransfer();
      Object.keys(values).forEach(kind => clipboardData.setData(kind, values[kind]));
      document.activeElement.dispatchEvent(new ClipboardEvent(type, {
        clipboardData, bubbles: true, cancelable: true,
      }));
      return clipboardData.getData('text/plain');
    }, [name, data]);
    await text.click();
    await send('paste', {
      'text/plain': 'x\ty\nz\tw',
      'text/html': '<table><tr><td>x</td><td>y</td></tr><tr><td>z</td><td>w</td></tr></table>',
    });
    await expectMarkdown(markdown(['x', 'y'], ['z', 'w']));
    await cell('w').click();
    await send('paste', { 'text/plain': '1\t2\n3\t4' });
    await expectMarkdown('| x | y |  |\n| --- | --- | --- |\n| z | 1 | 2 |\n|  | 3 | 4 |');
    await cell('1').hover();
    await page.mouse.down();
    await cell('4').hover();
    await page.mouse.up();
    await expect(selected).toHaveCount(4);
    expect(await send('copy', {})).toBe('1\t2\n3\t4');
    await expectCalm();
  });
});

test.describe('the look', () => {
  const RICH = '| **Name** | Kind |\n| :--- | ---: |\n| `x \\| y` and [link](https://a.example) | one<br>two |\n|  |  |';

  test('is the same in the view', async ({ page }) => {
    const { text, view } = await open(page, { value: `One\n\n${RICH}\n\nTwo`, view: 1 });
    for (const target of ['th >> nth=0', 'td >> nth=0', 'td >> nth=1', 'td >> nth=2']) {
      const [ours, theirs] = [text.locator(target), view.locator(target)];
      expect(await typography(ours)).toEqual(await typography(theirs));
      const [a, b] = [await ours.boundingBox(), await theirs.boundingBox()];
      expect(Math.abs(a.width - b.width)).toBeLessThan(1);
      expect(Math.abs(a.height - b.height)).toBeLessThan(1);
    }
    const boxes = [text, view].map(place => place.locator('.rn-md-table'));
    const [a, b] = [await boxes[0].boundingBox(), await boxes[1].boundingBox()];
    expect(Math.abs(a.height - b.height)).toBeLessThan(1);
    const below = async (place, box) => (
      (await place.getByText('Two', { exact: true }).boundingBox()).y - box.y
    );
    expect(Math.abs(await below(text, a) - await below(view, b))).toBeLessThan(1);
  });

  ['page', 'sheet', 'dialog'].forEach((host) => {
    test(`a wide table scrolls in its own box in a ${host}`, async ({ page }) => {
      const {
        text, view, box, button, cell, expectMarkdown, expectCalm,
      } = await open(page, { value: WIDE, host, view: 1 });
      expect(await scrollsSideways(page)).toBe(false);
      for (const place of [box, view.locator('.rn-md-table')]) {
        expect(await place.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
      }
      expect((await cell('Head number 3').boundingBox()).width).toBeGreaterThanOrEqual(120);

      await cell('Head number 0').hover();
      await expect(button('Add a column')).toHaveCount(0);
      await text.locator('th').last().scrollIntoViewIfNeeded();
      await text.locator('th').last().hover();
      await button('Add a column').click();
      // The new column is where one can see it.
      await expect(text.locator('th').last()).toBeInViewport();
      await page.keyboard.type('Last');
      expect(await scrollsSideways(page)).toBe(false);
      await expectMarkdown(WIDE.split('\n').map((line, index) => `${line} ${['Last', '---', ''][index]} |`).join('\n'));
      await expectCalm();
    });
  });

  test('one cell is enough for a table', async ({ page }) => {
    const {
      cell, button, openMenu, item, expectMarkdown, expectCalm,
    } = await open(page, { value: '| a |\n| --- |' });
    await cell('a').hover();
    await button('Add a row').click();
    await expectMarkdown('| a |\n| --- |\n|  |');
    await undo(page);
    await openMenu('column', 'a');
    await item('Delete column').click();
    await expectMarkdown('');
    await undo(page);
    await expectMarkdown('| a |\n| --- |');
    await expectCalm();
  });
});

test.describe('beside other features', () => {
  test('the slash menu puts one in, with the cursor in the first cell, but not in a cell', async ({ page }) => {
    const { text, panel, expectMarkdown, expectCalm } = await open(page, { features: ['table', 'slash'], value: '' });
    await text.click();
    await page.keyboard.type('/table');
    await expect(panel.getByRole('option', { name: /Table/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('x');
    await expectMarkdown(markdown(['x', '', ''], ['', '', ''], ['', '', '']));
    await page.keyboard.press('Tab');
    await page.keyboard.type('/table');
    await expect(panel.getByRole('option', { name: /Table/ })).toHaveCount(0);
    await expectCalm();
  });

  const PLACES = [
    ['a list', 'lists', 'ul', '- one\n\n  | a | b |\n  | --- | --- |\n  | c | d |'],
    ['a quote', 'blocks', 'blockquote', '> | a | b |\n> | --- | --- |\n> | c | d |'],
    ['a toggle', 'toggle', '.rn-md-toggle', '> [!toggle]+ More\n>\n> | a | b |\n> | --- | --- |\n> | c | d |'],
    ['a callout', 'callout', '.rn-md-callout', '> [!NOTE]\n>\n> | a | b |\n> | --- | --- |\n> | c | d |'],
  ];
  PLACES.forEach(([place, feature, around, value]) => {
    test(`works in ${place}`, async ({ page }) => {
      const {
        text, cell, openMenu, item, expectMarkdown, expectCalm,
      } = await open(page, { features: ['table', feature], value });
      await expect(text.locator(`${around} .rn-md-table`)).toHaveCount(1);
      const last = value.match(/^.*\| c \| d \|$/m)[0];
      await cell('d').click();
      await page.keyboard.press('Tab');
      await page.keyboard.type('n');
      await expectMarkdown(value.replace(last, `${last}\n${last.replace('| c | d |', '| n |  |')}`));
      await openMenu('row', 'n');
      await item('Delete row').click();
      await expectMarkdown(value);
      await expectCalm();
    });
  });
});
