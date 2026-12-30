/** What no feature can check by itself: how they get along. */
const { test, expect } = require('@playwright/test');
const { MOD, open } = require('./page');
const { fakeWeb, picture } = require('../features/media/fakeWeb');

const closed = page => page.evaluate(() => window.harness.closed);

test('the handle of a tall picture is at its top, beside the words of a line', async ({ page }) => {
  await fakeWeb(page);
  const { text, expectCalm } = await open(page, {
    value: `Words\n\n![](${picture(600, 400)})\n\nWith one ![|60](${picture(600, 600)}) in it`,
  });
  const image = text.locator('.rn-md-image').first();
  const handle = page.getByTestId('block-handle');
  await expect.poll(async () => (await image.boundingBox()).height).toBeGreaterThan(200);

  await image.hover();
  await expect(handle).toBeVisible();
  const [box, grip] = [await image.boundingBox(), await handle.boundingBox()];
  expect(grip.y - box.y).toBeGreaterThanOrEqual(0);
  expect(grip.y - box.y).toBeLessThan(12);

  const line = text.locator('p').last();
  await line.hover({ position: { x: 10, y: 45 } });
  await expect.poll(async () => (await handle.boundingBox()).y).toBeGreaterThan((await line.boundingBox()).y + 15);
  await expectCalm();
});

for (const host of ['sheet', 'dialog']) {
  test(`Escape in a ${host}: the menu, the block, and only then the ${host}`, async ({ page }) => {
    const { panel, text, focusEnd } = await open(page, { value: 'Hello there', host });
    await focusEnd();
    await page.keyboard.type(' /');
    await expect(panel).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(text.locator('.rn-md-selected-block')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(text.locator('.rn-md-selected-block')).toHaveCount(1);
    expect(await closed(page)).toBe(0);

    await page.keyboard.press('Escape');
    await expect.poll(() => closed(page)).toBe(1);
  });
}

/** What the menus list with every feature in them, and what each entry writes. */
const BLOCKS = [
  ['Text', 'words'],
  ['Heading 1', '# words'],
  ['Heading 2', '## words'],
  ['Heading 3', '### words'],
  ['Toggle', '> [!toggle]+ words'],
  ['Quote', '> words'],
  ['Callout', '> [!NOTE]\n> words'],
  ['Divider', '---\n\nwords'],
  ['Bulleted list', '- words'],
  ['Numbered list', '1. words'],
  ['To-do list', '- [ ] words'],
  ['Code', '```\nwords\n```'],
  ['Table', '| words |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'],
];
const TURNS = [
  'Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Bulleted list', 'Numbered list', 'To-do list',
  'Toggle', 'Quote', 'Callout', 'Code',
];

test.describe('the menus', () => {
  test('the slash menu lists every block, by group', async ({ page }) => {
    const { panel, focusEnd } = await open(page);
    await focusEnd();
    await page.keyboard.type('/');
    await expect(panel.locator('.rn-md-menu__title'))
      .toHaveText([...BLOCKS.map(([title]) => title), 'Image', 'Embed']);
    await expect(panel.locator('.rn-md-menu__group')).toHaveText(['Basic blocks', 'Lists', 'Advanced', 'Media']);
  });

  for (const [title, written] of BLOCKS) {
    test(`${title} from the slash menu is the same after it was saved`, async ({ page }) => {
      const {
        panel, text, focusEnd, expectMarkdown, expectCalm,
      } = await open(page, { value: 'one' });
      await focusEnd();
      await page.keyboard.press('Enter');
      await page.keyboard.type(`/${title.toLowerCase()}`);
      await expect(panel.locator('[aria-selected="true"] .rn-md-menu__title')).toHaveText(title);
      await page.keyboard.press('Enter');
      await expect(panel).toHaveCount(0);
      await expect(text).toBeFocused();
      await page.keyboard.type('words');
      await expectMarkdown(`one\n\n${written}`);

      const before = await page.evaluate(() => window.harness.editor.getJSON());
      await page.evaluate(() => window.harness.setValue(''));
      await expectMarkdown('');
      await page.evaluate(value => window.harness.setValue(value), `one\n\n${written}`);
      await expectMarkdown(`one\n\n${written}`);
      // After a block that text cannot follow, the open note has an empty line.
      const filled = ({ content }) => content.filter(node => node.type !== 'paragraph' || node.content);
      expect(filled(await page.evaluate(() => window.harness.editor.getJSON()))).toEqual(filled(before));
      await expectCalm();
    });
  }

  test('the grip and the bar over a selection turn a block into the same kinds', async ({ page }) => {
    const { text, select, panel } = await open(page, { value: 'one' });
    await text.getByText('one').hover();
    await page.getByRole('button', { name: 'Block options' }).click();
    await panel.getByRole('option', { name: 'Turn into' }).click();
    const kinds = async list => (await list.locator('.rn-md-menu__title').allTextContents()).map(name => name.trim());
    await expect.poll(async () => (await kinds(panel)).sort()).toEqual([...TURNS].sort());
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    await select('one');
    await page.getByTestId('format-bar').getByRole('button', { name: 'Turn into' }).click();
    await expect.poll(async () => (await kinds(page.getByTestId('format-menu'))).sort()).toEqual([...TURNS].sort());
  });
});

test('a whole note by keyboard, taken back to nothing and forth again', async ({ page }) => {
  const {
    text, panel, focusEnd, markdown, expectMarkdown, expectCalm,
  } = await open(page);
  const press = async (...keys) => { for (const key of keys) await page.keyboard.press(key); };
  await focusEnd();
  await page.keyboard.type('# Trip');
  await press('Enter');
  await page.keyboard.type('Leave at **nine**, not `later`.');
  await press('Enter');
  await page.keyboard.type('[] tickets');
  await press('Enter');
  await page.keyboard.type('bags');
  await press('Enter', 'Tab');
  await page.keyboard.type('socks');
  await press(`${MOD}+Enter`, 'Enter', 'Enter', 'Enter');
  await page.keyboard.type('/callout');
  await expect(panel).toBeVisible();
  await press('Enter');
  await page.keyboard.type('mind the gap');
  await press('Enter', 'Enter');
  await page.keyboard.type('> plain words');
  await press('Enter', 'Enter');
  await page.keyboard.type('/table');
  await expect(panel).toBeVisible();
  await press('Enter');
  await page.keyboard.type('day');
  await press('Tab');
  await page.keyboard.type('place');
  await press(`${MOD}+Enter`);
  await page.keyboard.type('```js');
  await press('Enter');
  await page.keyboard.type('go();');
  await press(`${MOD}+Enter`);
  await page.keyboard.type('The end.');

  const note = [
    '# Trip', 'Leave at **nine**, not `later`.', '- [ ] tickets\n- [ ] bags\n  - [x] socks',
    '> [!NOTE]\n> mind the gap', '> plain words',
    '| day | place |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |',
    '```js\ngo();\n```', 'The end.',
  ].join('\n\n');
  await expectMarkdown(note);
  await expect(text.locator('.rn-md-callout')).toHaveCount(1);

  const travel = async (key, target) => {
    for (let i = 0; i < 80 && (await markdown()) !== target; i += 1) await press(key);
    await expectMarkdown(target);
  };
  await travel(`${MOD}+z`, '');
  await travel(`${MOD}+Shift+z`, note);
  await expect(text).toBeFocused();
  await expectCalm();
});

test.describe('blocks in blocks', () => {
  const TABLE = '| a | b |\n| --- | --- |\n| c | d |';
  const quote = (head, body) => [head, ...body.split('\n')].map(line => `> ${line}`.trim()).join('\n');

  test('a table, a picture and code in a callout and in a toggle', async ({ page }) => {
    await fakeWeb(page);
    const body = `Words\n\n${TABLE}\n\n![Bay|80](${picture(400, 200)})\n\n\`\`\`js\ngo();\n\`\`\`\n\n- [ ] todo`;
    const value = `${quote('[!TIP]', body)}\n\n${quote('[!toggle]+ More', body)}\n\nEnd`;
    const { text, view, focusEnd, expectMarkdown, expectCalm } = await open(page, { value, view: 1 });
    for (const root of [text, view]) {
      for (const holder of ['.rn-md-callout', '.rn-md-toggle']) {
        const inside = root.locator(holder);
        await expect(inside.locator('td')).toHaveCount(2);
        await expect(inside.locator('[alt="Bay"]')).toBeVisible();
        await expect(inside.locator('pre')).toHaveText(/go\(\);/);
        await expect(inside.locator('input[type="checkbox"]')).toHaveCount(1);
      }
    }
    // Editing one of them writes all of it again.
    const cell = text.locator('.rn-md-callout td').first();
    await cell.click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expectMarkdown(value.replace('| c |', '| c! |'));
    await focusEnd();
    await page.keyboard.type('.');
    await expectMarkdown(`${value.replace('| c |', '| c! |')}.`);
    await expectCalm();
  });

  for (const [title, head] of [['Callout', '[!NOTE]\n>'], ['Toggle', '[!toggle]+ Title\n>']]) {
    test(`the slash menu puts a table in a ${title.toLowerCase()}`, async ({ page }) => {
      const {
        panel, text, select, expectMarkdown, expectCalm,
      } = await open(page, { value: `> ${head} inside\n\nafter` });
      await select('inside', { cursor: true });
      await page.keyboard.press('Enter');
      await page.keyboard.type('/table');
      await expect(panel).toBeVisible();
      await page.keyboard.press('Enter');
      await page.keyboard.type('x');
      await expect(text.locator(`.rn-md-${title.toLowerCase()} th`).first()).toHaveText('x');
      await expectMarkdown([
        `> ${head} inside`, '>', '> | x |  |  |', '> | --- | --- | --- |', '> |  |  |  |', '> |  |  |  |', '', 'after',
      ].join('\n'));
      await expectCalm();
    });
  }
});

test.describe('the handle of a table', () => {
  const VALUE = 'one\n\n| a | b |\n| --- | --- |\n| c | d |\n\ntwo';
  const start = async (page) => {
    const editor = await open(page, { value: VALUE });
    const grip = page.getByRole('button', { name: 'Block options' });
    await editor.text.locator('th').first().hover();
    await expect(grip).toBeVisible();
    return { ...editor, grip };
  };

  test('is clear of the table and of its own buttons', async ({ page }) => {
    const { text, grip } = await start(page);
    const [box, table] = [await grip.boundingBox(), await text.locator('table').boundingBox()];
    expect(box.x + box.width).toBeLessThanOrEqual(table.x);
    // Each of them gets its own press, whatever lies over it.
    const row = page.getByRole('button', { name: 'Row options' });
    await row.click();
    await expect(page.getByTestId('table-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('table-menu')).toBeHidden();
    await text.locator('th').first().hover();
    await grip.click();
    await expect(page.getByRole('option', { name: 'Delete' })).toBeVisible();
  });

  test('duplicates and deletes it, and undo brings it back', async ({ page }) => {
    const { text, grip, expectMarkdown, expectCalm } = await start(page);
    const TABLE = VALUE.split('\n\n')[1];
    await grip.click();
    await page.getByRole('option', { name: 'Duplicate' }).click();
    await expectMarkdown(`one\n\n${TABLE}\n\n${TABLE}\n\ntwo`);
    await text.locator('th').first().hover();
    await grip.click();
    await page.getByRole('option', { name: 'Delete' }).click();
    await expectMarkdown(VALUE);
    await page.keyboard.press(`${MOD}+z`);
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown(VALUE);
    await expectCalm();
  });

  test('drags it past a line, but not into a cell of another', async ({ page }) => {
    const { text, grip, expectMarkdown, expectCalm } = await start(page);
    const TABLE = VALUE.split('\n\n')[1];
    const from = await grip.boundingBox();
    const to = await text.getByText('two').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
    await page.mouse.move(to.x + 20, to.y + to.height - 2, { steps: 6 });
    await expect(page.getByTestId('drop-line')).toBeVisible();
    await page.mouse.up();
    await expectMarkdown(`one\n\ntwo\n\n${TABLE}`);

    const line = await text.getByText('one').boundingBox();
    await page.mouse.move(line.x + 10, line.y + line.height / 2);
    const start2 = await grip.boundingBox();
    const cell = await text.locator('td').first().boundingBox();
    await page.mouse.move(start2.x + start2.width / 2, start2.y + start2.height / 2);
    await page.mouse.down();
    await page.mouse.move(start2.x + 40, start2.y + 30, { steps: 4 });
    await page.mouse.move(cell.x + 20, cell.y + cell.height - 4, { steps: 6 });
    await page.mouse.up();
    await expectMarkdown(`two\n\n${TABLE}\n\none`);
    await expectCalm();
  });
});

test('an icon whose font has not loaded covers nothing', async ({ page }) => {
  await page.route(/fonts\.gstatic\.com.*icons/i, route => route.abort());
  const { text, select } = await open(page, { value: 'Some words to press' });
  const line = text.locator('p').first();
  await line.hover({ position: { x: 5, y: 10 } });
  const handle = await page.getByTestId('block-handle').boundingBox();
  await expect(page.getByTestId('block-handle')).toBeVisible();
  expect(handle.x + handle.width).toBeLessThanOrEqual((await line.boundingBox()).x);
  await line.click({ position: { x: 5, y: 10 } });
  await expect(text).toBeFocused();
  await expect(text.locator('.rn-md-selected-block')).toHaveCount(0);
  await select('words');
  const icons = await page.locator('.rn-md-icon:visible').evaluateAll(all => all.map(icon => icon.offsetWidth));
  expect(icons.length).toBeGreaterThan(1);
  expect(Math.max(...icons)).toBeLessThanOrEqual(24);
});
