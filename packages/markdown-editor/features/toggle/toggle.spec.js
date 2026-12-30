const { test, expect } = require('@playwright/test');
const { MOD, open: openPage, typography } = require('../../testing/page');

const HINT = 'Empty. Click to add something.';

const open = async (page, { features = ['toggle'], ...options } = {}) => {
  const editor = await openPage(page, { features, ...options });
  const { text } = editor;
  return {
    ...editor,
    line: words => text.getByText(words, { exact: true }),
    arrows: text.locator('.rn-md-toggle__arrow'),
    hint: text.getByRole('button', { name: HINT }),
    /** Waits until the cursor is in the block with `words`, `at` characters in. */
    expectCursor: (words, at) => expect.poll(() => page.evaluate(() => {
      const { empty, $from } = window.harness.editor.state.selection;
      return empty ? [$from.parent.textContent, $from.parentOffset] : 'a selection';
    })).toEqual([words, at]),
  };
};

/** Where everything with text is, measured from the top left of `root`. */
const places = (root, selector) => root.evaluate((element, wanted) => {
  const from = element.getBoundingClientRect();
  return Array.from(element.querySelectorAll(wanted))
    // What a closed <details> hides still has a place, but cannot be seen.
    .filter(child => child.checkVisibility())
    .map((child) => {
      const range = document.createRange();
      range.selectNodeContents(child);
      const box = (child.childNodes.length ? range : child).getBoundingClientRect();
      return [child.textContent, Math.round(box.left - from.left), Math.round(box.top - from.top)];
    });
}, selector);

test.describe('writing one', () => {
  test('>> makes a toggle, Enter goes inside, and Enter on an empty line leaves', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await open(page);
    await text.click();
    await page.keyboard.type('>> Packing **list**');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Socks');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Shirts');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Below');
    await expectMarkdown('> [!toggle]+ Packing **list**\n> Socks\n>\n> Shirts\n\nBelow');
    await expectCalm();
  });

  test('what the markdown says works too, open or closed', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await open(page);
    await text.click();
    await page.keyboard.type('> [!toggle]- Closed');
    await page.keyboard.press('Enter');
    await page.keyboard.type('> [!toggle]+ Open');
    await expectMarkdown('> [!toggle]- Closed\n\n> [!toggle]+ Open');
    await expectCalm();
  });

  test('Backspace right after >> gives back what was typed', async ({ page }) => {
    const { text, expectMarkdown } = await open(page);
    await text.click();
    await page.keyboard.type('>> ');
    await expect(text.locator('.rn-md-toggle')).toHaveCount(1);
    await page.keyboard.press('Backspace');
    await expect(text.locator('.rn-md-toggle')).toHaveCount(0);
    await page.keyboard.type('x');
    await expectMarkdown('\\>> x');
  });

  test('the shortcut makes the first line the title and the rest the body, and back', async ({ page }) => {
    const { text, select, expectMarkdown, expectCalm } = await open(page, { value: 'One\n\nTwo\n\nThree' });
    await select('One');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press(`${MOD}+Alt+7`);
    await expectMarkdown('> [!toggle]+ One\n> Two\n>\n> Three');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('One\n\nTwo\n\nThree');
    await expect(text.locator('.rn-md-toggle')).toHaveCount(0);
    await expectCalm();
  });
});

test.describe('opening and closing', () => {
  const VALUE = 'Above\n\n> [!toggle]+ Title\n> Inside\n\nBelow';

  test('the arrow does it, is saved, and is one undo step', async ({ page }) => {
    const { arrows, line, select, expectMarkdown, expectCalm } = await open(page, { value: VALUE });
    await select('Inside', { cursor: true });
    await page.keyboard.type('!');
    await expect(arrows).toHaveAccessibleName('Close toggle');
    await arrows.click();
    await expectMarkdown('Above\n\n> [!toggle]- Title\n> Inside!\n\nBelow');
    await expect(line('Inside!')).toBeHidden();
    await expect(arrows).toHaveAttribute('aria-expanded', 'false');
    await expect(arrows).toHaveAccessibleName('Open toggle');

    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('Above\n\n> [!toggle]+ Title\n> Inside!\n\nBelow');
    await expect(line('Inside!')).toBeVisible();
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown(VALUE);
    await expectCalm();
  });

  test('closing it around the cursor leaves the cursor in the title', async ({ page }) => {
    const { arrows, select, expectCursor, expectMarkdown } = await open(page, { value: VALUE });
    await select('Ins', { cursor: true });
    await arrows.click();
    await expectCursor('Title', 5);
    await page.keyboard.type('!');
    await expectMarkdown('Above\n\n> [!toggle]- Title!\n> Inside\n\nBelow');
  });

  test('closing it leaves a cursor elsewhere alone', async ({ page }) => {
    const { arrows, select, expectCursor, text } = await open(page, { value: VALUE });
    await select('Bel', { cursor: true });
    await arrows.click();
    await expectCursor('Below', 3);
    await expect(text).toBeFocused();
  });

  test('Mod-Enter does it in the title and nowhere else', async ({ page }) => {
    const { select, expectMarkdown } = await open(page, { value: VALUE });
    await select('Tit', { cursor: true });
    await page.keyboard.press(`${MOD}+Enter`);
    await expectMarkdown(VALUE.replace('+', '-'));
    await page.keyboard.press(`${MOD}+Enter`);
    await expectMarkdown(VALUE);
    await select('Ins', { cursor: true });
    await page.keyboard.press(`${MOD}+Enter`);
    await page.keyboard.type('x');
    expect(await page.evaluate(() => window.harness.markdown)).toContain('[!toggle]+ Title');
  });
});

test.describe('an empty one', () => {
  test('says so only while it is open and has nothing in it', async ({ page }) => {
    const { hint, arrows, expectCalm } = await open(page, {
      value: '> [!toggle]+ Full\n> Text\n\n> [!toggle]- Shut\n\n> [!toggle]+ Empty',
    });
    await expect(hint).toHaveCount(1);
    await expect(hint).toBeVisible();
    await arrows.nth(2).click();
    await expect(hint).toHaveCount(0);
    await arrows.nth(1).click();
    await expect(hint).toHaveCount(1);
    await expectCalm();
  });

  test('a click on the hint starts writing inside', async ({ page }) => {
    const { hint, expectMarkdown, expectCalm } = await open(page, { value: '> [!toggle]+ Title\n\nBelow' });
    await hint.click();
    await expect(hint).toHaveCount(0);
    await page.keyboard.type('Inside');
    await expectMarkdown('> [!toggle]+ Title\n> Inside\n\nBelow');
    await expectCalm();
  });

  test('its title shows what it is until there is one', async ({ page }) => {
    const { text, select } = await open(page, { value: 'a\n\n> [!toggle]-' });
    await select('a', { cursor: true });
    await page.keyboard.press('ArrowDown');
    const title = text.locator('.rn-md-toggle__title');
    await expect(title).toHaveAttribute('data-placeholder', 'Toggle');
    await page.keyboard.type('T');
    await expect(title).not.toHaveClass(/is-empty/);
  });
});

test.describe('the keyboard around a closed one', () => {
  const VALUE = 'The line above\n\n> [!toggle]- The title\n> Hidden one\n>\n> Hidden two\n\nThe line below';

  test('up and down go past what is hidden, in the same column', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await open(page, { value: VALUE });
    const caret = () => page.evaluate(() => {
      const { state: { selection }, view } = window.harness.editor;
      return { line: selection.$from.parent.textContent, left: view.coordsAtPos(selection.from).left };
    });
    await select('The li', { cursor: true });
    const { left } = await caret();
    const steps = [['Down', 'The title'], ['Down', 'The line below'], ['Up', 'The title'], ['Up', 'The line above']];
    for (const [key, words] of steps) {
      await page.keyboard.press(`Arrow${key}`);
      await expect.poll(async () => (await caret()).line).toBe(words);
      // As near as the letters of the line allow.
      expect(Math.abs((await caret()).left - left)).toBeLessThan(8);
    }
    await expectMarkdown(VALUE);
    await expectCalm();
  });

  test('left and right go past it too', async ({ page }) => {
    const { select, expectCursor, expectMarkdown } = await open(page, { value: VALUE });
    await select('The title', { cursor: true });
    await page.keyboard.press('ArrowRight');
    await expectCursor('The line below', 0);
    await page.keyboard.press('ArrowLeft');
    await expectCursor('The title', 9);
    await expectMarkdown(VALUE);
  });

  test('down from one that ends the text goes to the line below it', async ({ page }) => {
    const { select, expectMarkdown } = await open(page, { value: '> [!toggle]- Title\n> Hidden' });
    await select('Title', { cursor: true });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('Below');
    await expectMarkdown('> [!toggle]- Title\n> Hidden\n\nBelow');
  });

  test('Enter in its title makes a line below, not inside', async ({ page }) => {
    const { select, line, expectMarkdown } = await open(page, { value: VALUE });
    await select('The title', { cursor: true });
    await page.keyboard.press('Enter');
    await page.keyboard.type('New');
    await expectMarkdown(VALUE.replace('\n\nThe line below', '\n\nNew\n\nThe line below'));
    await expect(line('Hidden one')).toBeHidden();
  });

  test('Shift with the arrows selects over it, and cutting takes it whole', async ({ page }) => {
    const { select, expectMarkdown, expectCalm } = await open(page, { value: VALUE });
    await select('The line above', { cursor: true });
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Backspace');
    await expectMarkdown('The line above');
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown(VALUE);
    await expectCalm();
  });

  test('Backspace at the start of the title leaves the text without the toggle', async ({ page }) => {
    const { select, line, text, expectMarkdown } = await open(page, { value: VALUE });
    await select('The title');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    await expectMarkdown('The line above\n\nThe title\n\nHidden one\n\nHidden two\n\nThe line below');
    await expect(text.locator('.rn-md-toggle')).toHaveCount(0);
    await expect(line('Hidden one')).toBeVisible();
  });
});

test('undo of an edit in one that was closed since opens it', async ({ page }) => {
  const { arrows, line, select, expectMarkdown } = await open(page, { value: '> [!toggle]+ Title\n> Inside\n\nBelow' });
  await select('Inside', { cursor: true });
  await page.keyboard.type('!');
  await arrows.click();
  await expect(line('Inside!')).toBeHidden();
  await page.keyboard.press(`${MOD}+z`);
  await page.keyboard.press(`${MOD}+z`);
  await expectMarkdown('> [!toggle]+ Title\n> Inside\n\nBelow');
  await expect(line('Inside')).toBeVisible();
});

test('a selection that is set inside a closed one opens it', async ({ page }) => {
  const { line, select } = await open(page, { value: '> [!toggle]- Outer\n> > [!toggle]- Inner\n> > Deep' });
  await expect(line('Deep')).toBeHidden();
  await select('Deep');
  await expect(line('Deep')).toBeVisible();
});

test('everything can be selected and replaced', async ({ page }) => {
  const { text, focusEnd, expectMarkdown, expectCalm } = await open(page, {
    value: '> [!toggle]- First\n> Hidden\n\nMiddle\n\n> [!toggle]+ Last\n> Shown',
  });
  await focusEnd();
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press('Backspace');
  await expectMarkdown('');
  await expect(text.locator('.rn-md-toggle')).toHaveCount(0);
  await page.keyboard.type('New');
  await expectMarkdown('New');
  await expectCalm();
});

test('a selection dragged out of one takes the text on both sides', async ({ page }) => {
  const { line, expectMarkdown, expectCalm } = await open(page, { value: 'Above\n\n> [!toggle]+ Title\n> Inside\n\nBelow' });
  const from = await line('Inside').boundingBox();
  const to = await line('Below').boundingBox();
  await page.mouse.move(from.x + 1, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 200, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type('New');
  await expectMarkdown('Above\n\n> [!toggle]+ Title\n> New');
  await expectCalm();
});

test.describe('edit and preview', () => {
  const VALUE = [
    'Before', '> [!toggle]+ Open with **bold**\n> First\n>\n> ## Heading\n>\n> Last',
    '> [!toggle]- Closed\n> Hidden', '> [!toggle]+ Outer\n> > [!toggle]+ Inner\n> > Deep\n>\n> > [!toggle]-',
    '> A quote\n>\n> > [!toggle]+ In a quote\n> > Text', 'After',
  ].join('\n\n');

  test('are the same type in the same places', async ({ page }) => {
    const { text, view, expectCalm } = await open(page, { view: 1, value: VALUE });
    await page.evaluate(() => document.fonts.ready);
    for (const element of ['.rn-md-toggle__title', '.rn-md-toggle__title strong', '.rn-md-toggle p', '.rn-md-toggle h2']) {
      expect(await typography(text.locator(element).first()), element)
        .toEqual(await typography(view.locator(element).first()));
    }
    const written = 'p:not(.rn-md-toggle__empty), h2';
    expect(await places(text, written)).toEqual(await places(view, written));
    expect(await places(text, '.rn-md-toggle__arrow')).toEqual(await places(view, '.rn-md-toggle__arrow'));
    const heights = root => root.locator('.rn-md-toggle')
      .evaluateAll(all => all.map(({ offsetHeight }) => offsetHeight));
    expect(await heights(text)).toEqual(await heights(view));
    await expectCalm();
  });

  test('opening one in the preview is not an edit, and lasts', async ({ page }) => {
    const { view, expectCalm } = await open(page, {
      view: 1, value: '> [!toggle]- Closed\n> Hidden\n\n> [!toggle]+ Open\n> Shown',
    });
    const hidden = view.getByText('Hidden', { exact: true });
    const shown = view.getByText('Shown', { exact: true });
    await expect(hidden).toBeHidden();
    await view.getByText('Closed').click();
    await expect(hidden).toBeVisible();
    await view.getByText('Open').click();
    await expect(shown).toBeHidden();
    expect(await page.evaluate(() => window.harness.changes)).toEqual([]);

    // Another line changes, and the text is drawn again.
    await page.evaluate(() => window.harness.setValue(
      '> [!toggle]- Closed\n> Hidden\n\n> [!toggle]+ Open\n> Shown\n\nNew',
    ));
    await expect(view.getByText('New')).toBeVisible();
    await expect(hidden).toBeVisible();
    await expect(shown).toBeHidden();
    await expectCalm();
  });

  test('the preview opens from the keyboard', async ({ page }) => {
    const { view } = await open(page, { view: 1, value: '> [!toggle]- Closed\n> Hidden' });
    await view.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(view.getByText('Hidden', { exact: true })).toBeVisible();
  });
});
