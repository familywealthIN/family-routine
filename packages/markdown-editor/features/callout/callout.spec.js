const { test, expect } = require('@playwright/test');
const { MOD, open: openPage, typography } = require('../../testing/page');

const open = async (page, { features = ['callout'], ...options } = {}) => {
  const editor = await openPage(page, { features, ...options });
  const { text } = editor;
  const menu = page.getByTestId('callout-kinds');
  return {
    ...editor,
    menu,
    icon: text.locator('.rn-md-callout__icon'),
    row: name => menu.getByRole('option', { name }),
    current: menu.locator('[aria-selected="true"]'),
    line: words => text.getByText(words, { exact: true }),
  };
};

test.describe('writing one', () => {
  test('!!! makes a note, Enter adds lines, and Enter on an empty last line leaves', async ({ page }) => {
    const { text, icon, expectMarkdown, expectCalm } = await open(page);
    await text.click();
    await page.keyboard.type('!!! One');
    await expect(icon).toHaveAccessibleName('Note. Change the kind');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Two');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Below');
    await expectMarkdown('> [!NOTE]\n> One\n>\n> Two\n\nBelow');
    await expectCalm();
  });

  test('the markdown for it works for every kind, in any letter case', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await open(page);
    await text.click();
    for (const name of ['note', 'Tip', 'IMPORTANT', 'warning', 'Caution']) {
      await page.keyboard.type(`> [!${name}] ${name} text`);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }
    await expectMarkdown([
      '> [!NOTE]\n> note text', '> [!TIP]\n> Tip text', '> [!IMPORTANT]\n> IMPORTANT text',
      '> [!WARNING]\n> warning text', '> [!CAUTION]\n> Caution text',
    ].join('\n\n'));
    await expect(text.locator('.rn-md-callout')).toHaveCount(5);
    await expect(text.locator('blockquote')).toHaveCount(0);
    await expectCalm();
  });

  test('Enter after the name works as in a file, and an unknown name stays a quote', async ({ page }) => {
    const { text, expectMarkdown } = await open(page);
    await text.click();
    await page.keyboard.type('> [!tip]');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Rest');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('> [!info] Words');
    await expectMarkdown('> [!TIP]\n> Rest\n\n> [!info] Words');
    await expect(text.locator('.rn-md-callout')).toHaveCount(1);
    await expect(text.locator('blockquote')).toHaveCount(1);
  });

  test('Backspace right after !!! gives back what was typed', async ({ page }) => {
    const { text, expectMarkdown } = await open(page);
    await text.click();
    await page.keyboard.type('!!! ');
    await expect(text.locator('.rn-md-callout')).toHaveCount(1);
    await page.keyboard.press('Backspace');
    await expect(text.locator('.rn-md-callout')).toHaveCount(0);
    await page.keyboard.type('x');
    await expectMarkdown('!!! x');
  });

  test('the shortcut puts the selected lines in one and takes them out', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await open(page, { value: 'One\n\nTwo\n\nThree' });
    await select('One');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press(`${MOD}+Alt+9`);
    await expectMarkdown('> [!NOTE]\n> One\n>\n> Two\n\nThree');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('One\n\nTwo\n\nThree');
    await page.keyboard.press(`${MOD}+Alt+9`);
    await expectMarkdown('> [!NOTE]\n> One\n>\n> Two\n\nThree');
    // With the cursor on its first line, the shortcut goes back to text.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press(`${MOD}+Alt+9`);
    await expectMarkdown('One\n\nTwo\n\nThree');
    await expectCalm();
  });

  test('Backspace at its start takes the callout away and keeps the text', async ({ page }) => {
    const { select, text, expectMarkdown } = await open(page, { value: 'Above\n\n> [!TIP]\n> One\n>\n> Two\n\nBelow' });
    await select('One');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    await expectMarkdown('Above\n\nOne\n\nTwo\n\nBelow');
    await expect(text.locator('.rn-md-callout')).toHaveCount(0);
    await page.keyboard.type('x');
    await expectMarkdown('Above\n\nxOne\n\nTwo\n\nBelow');
  });
});

for (const host of ['page', 'sheet', 'dialog']) {
  test.describe(`the menu of kinds, in a ${host}`, () => {
    const VALUE = 'Above\n\n> [!WARNING]\n> Mind the gap\n\nBelow';

    test('opens on the icon at its kind and changes it, in one undo step', async ({ page }) => {
      const { icon, menu, row, current, text, select, expectMarkdown, expectCalm } = await open(page, { host, value: VALUE });
      await select('Mind', { cursor: true });
      await page.keyboard.type('!');
      await expect(icon).toHaveAttribute('aria-expanded', 'false');
      await icon.click();
      await expect(menu.getByRole('option')).toHaveText(['Note', 'Tip', 'Important', 'Warning', 'Caution']
        .map(name => new RegExp(name)));
      await expect(current).toContainText('Warning');
      await expect(icon).toHaveAttribute('aria-expanded', 'true');
      await expect(text).toBeFocused();

      await row('Tip').click();
      await expect(menu).toBeHidden();
      await expectMarkdown('Above\n\n> [!TIP]\n> Mind! the gap\n\nBelow');
      await expect(icon).toHaveAccessibleName('Tip. Change the kind');
      await expect(icon).toHaveAttribute('aria-expanded', 'false');

      // The cursor is where it was, and typing goes on from there.
      await page.keyboard.type('?');
      await expectMarkdown('Above\n\n> [!TIP]\n> Mind!? the gap\n\nBelow');
      await page.keyboard.press(`${MOD}+z`);
      await page.keyboard.press(`${MOD}+z`);
      await expectMarkdown('Above\n\n> [!WARNING]\n> Mind! the gap\n\nBelow');
      await expectCalm();
    });

    test('works from the keyboard', async ({ page }) => {
      const { icon, menu, current, select, expectMarkdown, expectCalm } = await open(page, { host, value: VALUE });
      await select('gap', { cursor: true });
      await icon.click();
      await expect(current).toContainText('Warning');
      await page.keyboard.press('ArrowDown');
      await expect(current).toContainText('Caution');
      await page.keyboard.press('Enter');
      await expect(menu).toBeHidden();
      await expectMarkdown(VALUE.replace('WARNING', 'CAUTION'));
      await expectCalm();
    });

    test('Escape, the icon and a press elsewhere close it, and only it', async ({ page }) => {
      const { icon, menu, line, select, markdown, expectCalm } = await open(page, { host, value: VALUE });
      await select('gap', { cursor: true });
      await icon.click();
      await expect(menu).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await icon.click();
      await expect(menu).toBeVisible();
      await icon.click();
      await expect(menu).toBeHidden();
      await icon.click();
      await expect(menu).toBeVisible();
      await line('Above').click();
      await expect(menu).toBeHidden();
      expect(await markdown()).toBe(VALUE);
      await expectCalm();
    });
  });
}

test('writing closes the menu and is written', async ({ page }) => {
  const { icon, menu, select, expectMarkdown } = await open(page, { value: '> [!NOTE]\n> One' });
  await select('One', { cursor: true });
  await icon.click();
  await expect(menu).toBeVisible();
  await page.keyboard.type('x');
  await expect(menu).toBeHidden();
  await expectMarkdown('> [!NOTE]\n> Onex');
});

test('the menu goes with its callout, and another icon moves it there', async ({ page }) => {
  const { icon, menu, current, select, expectMarkdown, expectCalm } = await open(page, {
    value: '> [!NOTE]\n> Outer\n>\n> > [!CAUTION]\n> > Inner',
  });
  await select('Outer', { cursor: true });
  await icon.nth(1).click();
  await expect(current).toContainText('Caution');
  await icon.first().click();
  await expect(current).toContainText('Note');
  await expect(icon.nth(1)).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => window.harness.setValue('Gone'));
  await expect(menu).toBeHidden();
  await expectMarkdown('Gone');
  await expectCalm();
});

test('the icon answers to Enter when it has the focus', async ({ page }) => {
  const { icon, current, menu, expectMarkdown, expectCalm } = await open(page, { value: '> [!NOTE]\n> One' });
  await icon.focus();
  await page.keyboard.press('Enter');
  await expect(current).toContainText('Note');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expectMarkdown('> [!TIP]\n> One');
  await expectCalm();
});

test('a selection dragged across its edge takes the text on both sides', async ({ page }) => {
  const { line, expectMarkdown, expectCalm } = await open(page, { value: 'Above\n\n> [!TIP]\n> One\n>\n> Two\n\nBelow' });
  const from = await line('Two').boundingBox();
  const to = await line('Below').boundingBox();
  await page.mouse.move(from.x + 1, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 200, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type('New');
  await expectMarkdown('Above\n\n> [!TIP]\n> One\n>\n> New');
  await expectCalm();
});

test('everything can be selected and replaced', async ({ page }) => {
  const { focusEnd, text, expectMarkdown, expectCalm } = await open(page, { value: '> [!TIP]\n> One\n\nMiddle\n\n> [!NOTE]\n> Two' });
  await focusEnd();
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press('Backspace');
  await expectMarkdown('');
  await expect(text.locator('.rn-md-callout')).toHaveCount(0);
  await expectCalm();
});

test('edit and preview are the same type and tint in the same places', async ({ page }) => {
  const { text, view, expectCalm } = await open(page, {
    view: 1,
    value: ['Before', ...['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'].map(kind => `> [!${kind}]\n> First **bold**\n>\n> Last`),
      '> [!TIP]\n> ## Heading\n>\n> > [!NOTE]\n> > Inner', '> [!NOTE]', '> Quote\n>\n> > [!TIP]\n> > In it', 'After'].join('\n\n'),
  });
  await page.evaluate(() => document.fonts.ready);
  for (const element of ['.rn-md-callout p', '.rn-md-callout strong', '.rn-md-callout h2', 'blockquote .rn-md-callout p']) {
    expect(await typography(text.locator(element).first()), element)
      .toEqual(await typography(view.locator(element).first()));
  }
  const looks = root => root.evaluate((element) => {
    const from = element.getBoundingClientRect();
    return Array.from(element.querySelectorAll('.rn-md-callout, .rn-md-callout__icon, .rn-md-callout__body > *, .rn-markdown > p'))
      .map((child) => {
        const box = child.getBoundingClientRect();
        const { backgroundColor, color, fontSize } = getComputedStyle(child);
        return [box.left - from.left, box.top - from.top, box.width, box.height].map(Math.round)
          .concat(backgroundColor, color, fontSize);
      });
  });
  expect(await looks(text)).toEqual(await looks(view));
  await expectCalm();
});

test('callouts and toggles hold each other, and closing the toggle hides the callout', async ({ page }) => {
  const VALUE = [
    '> [!TIP]\n>\n> > [!toggle]+ Title\n> >\n> > > [!NOTE]\n> > > Deep',
    '> [!toggle]- Shut\n> > [!CAUTION]\n> > Hidden',
  ].join('\n\n');
  const { text, view, line, select, expectMarkdown, expectCalm } = await open(page, {
    features: ['callout', 'toggle'], view: 1, value: VALUE,
  });
  await expect(line('Deep')).toBeVisible();
  await expect(line('Hidden')).toBeHidden();
  await expect(view.locator('.rn-md-callout .rn-md-toggle .rn-md-callout')).toHaveText(/Deep/);
  await select('Deep', { cursor: true });
  await page.keyboard.type('er');
  await expectMarkdown(VALUE.replace('Deep', 'Deeper'));
  await text.locator('.rn-md-toggle__arrow').first().click();
  await expect(line('Deeper')).toBeHidden();
  await expectMarkdown(VALUE.replace('Deep', 'Deeper').replace('+ Title', '- Title'));
  await expectCalm();
});
