const { test, expect } = require('@playwright/test');
const { MOD, open, typography } = require('../../testing/page');

const FEATURES = { features: ['code'] };
const fenced = (text, info = '') => `\`\`\`${info}\n${text}\n\`\`\``;
const LONG = `const long = '${'far past the edge '.repeat(20)}';`;

/** The editor on `value` with its first code block at hand. */
async function openCode(page, value, options = {}) {
  const opened = await open(page, { ...FEATURES, value, ...options });
  const block = opened.text.locator('.rn-code').first();
  return {
    ...opened,
    block,
    code: block.locator('code'),
    language: block.getByRole('button', { name: /^Language/ }),
    copy: block.getByRole('button', { name: 'Copy code' }),
  };
}

/** The cursor, or the ends of the selection, in the text of its block. */
const selection = page => page.evaluate(() => {
  const { $from, $to } = window.harness.editor.state.selection;
  return { block: $from.parent.type.name, from: $from.parentOffset, to: $to.parentOffset };
});

/** Selects from one place in the document to another, across blocks. */
async function selectRange(page, from, to) {
  await page.evaluate(range => window.harness.editor.chain().focus().setTextSelection(range).run(), { from, to });
  await expect(page.locator('.rn-markdown--editable')).toBeFocused();
}

/** Pastes as a browser would after copying `data` elsewhere. */
const paste = (text, data) => text.evaluate((element, types) => {
  const clipboardData = new DataTransfer();
  Object.keys(types).forEach(type => clipboardData.setData(type, types[type]));
  element.dispatchEvent(new ClipboardEvent('paste', {
    clipboardData, bubbles: true, cancelable: true,
  }));
}, data);

const pageScrollsSideways = page => page.evaluate(() => (
  document.documentElement.scrollWidth > document.documentElement.clientWidth
));

test.describe('typing', () => {
  test('three backticks and a language make a block, three Enters leave it', async ({ page }) => {
    const { text, focusEnd, expectMarkdown, expectCalm } = await openCode(page, '');
    await focusEnd();
    await page.keyboard.type('```js ');
    await page.keyboard.type('if (a) {');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('go();');
    await page.keyboard.press('Enter');
    await page.keyboard.type('stay();');
    await expectMarkdown(fenced('if (a) {\n  go();\n  stay();', 'js'));
    await expect(text.locator('.hljs-keyword')).toHaveText('if');

    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('After');
    await expectMarkdown(`${fenced('if (a) {\n  go();\n  stay();', 'js')}\n\nAfter`);
    await expectCalm();
  });

  test('Enter ends the fence as well', async ({ page }) => {
    const { text, focusEnd, expectMarkdown, expectCalm } = await openCode(page, 'Before');
    await focusEnd();
    await page.keyboard.press('Enter');
    await page.keyboard.type('```python');
    await page.keyboard.press('Enter');
    await expect(text.locator('.rn-code')).toHaveCount(1);
    await page.keyboard.type('a = 1');
    await expectMarkdown(`Before\n\n${fenced('a = 1', 'python')}`);
    await expectCalm();
  });

  test('Backspace right after the fence gives an ordinary line again', async ({ page }) => {
    const { text, focusEnd, expectMarkdown } = await openCode(page, '');
    await focusEnd();
    await page.keyboard.type('``` ');
    await expect(text.locator('.rn-code')).toHaveCount(1);
    await page.keyboard.press('Backspace');
    await expect(text.locator('.rn-code')).toHaveCount(0);
    await page.keyboard.type('hello');
    await expectMarkdown('hello');
  });

  test('a block that was emptied takes text again, and then lets go', async ({ page }) => {
    const { text, code, select, expectMarkdown, expectCalm } = await openCode(page, `${fenced('ab', 'js')}\n\nend`);
    await select('ab', { cursor: true });
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expectMarkdown('```js\n```\n\nend');
    await page.keyboard.type('new');
    await expect(code).toHaveText('new');
    await expectMarkdown(`${fenced('new', 'js')}\n\nend`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press('Backspace');
    await expectMarkdown('```js\n```\n\nend');
    await page.keyboard.press('Backspace');
    await expect(text.locator('.rn-code')).toHaveCount(0);
    await expectCalm();
  });

  test('Tab and Shift-Tab move the lines and keep the focus', async ({ page }) => {
    const { text, select, expectMarkdown } = await openCode(page, fenced('one\ntwo\nthree'));
    await select('one\ntwo');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expectMarkdown(fenced('    one\n    two\nthree'));
    await page.keyboard.press('Shift+Tab');
    await expectMarkdown(fenced('  one\n  two\nthree'));
    await expect(text).toBeFocused();
    await page.keyboard.press(`${MOD}+z`);
    await page.keyboard.press(`${MOD}+z`);
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown(fenced('one\ntwo\nthree'));
  });

  test('Mod-Enter, or down from the last line, goes on below', async ({ page }) => {
    const { select, expectMarkdown } = await openCode(page, fenced('one\ntwo'));
    await select('one', { cursor: true });
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => selection(page)).toEqual({ block: 'codeBlock', from: 7, to: 7 });
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => selection(page)).toMatchObject({ block: 'paragraph' });
    await page.keyboard.type('below');
    await expectMarkdown(`${fenced('one\ntwo')}\n\nbelow`);

    await select('one', { cursor: true });
    await page.keyboard.press(`${MOD}+Enter`);
    await page.keyboard.type('between');
    await expectMarkdown(`${fenced('one\ntwo')}\n\nbetween\n\nbelow`);
  });

  test('up from code that opens the note', async ({ page }) => {
    const { code, expectMarkdown } = await openCode(page, fenced('one'));
    await code.click({ position: { x: 3, y: 16 } });
    await expect.poll(() => selection(page)).toMatchObject({ from: 0 });
    await page.keyboard.press('ArrowUp');
    await page.keyboard.type('Title');
    await expectMarkdown(`Title\n\n${fenced('one')}`);
  });

  test('select all takes the code first and then the note', async ({ page }) => {
    const { select, expectMarkdown } = await openCode(page, `Before\n\n${fenced('one\ntwo')}\n\nAfter`);
    await select('one', { cursor: true });
    await page.keyboard.press(`${MOD}+a`);
    expect(await selection(page)).toEqual({ block: 'codeBlock', from: 0, to: 7 });
    await page.keyboard.type('x');
    await expectMarkdown(`Before\n\n${fenced('x')}\n\nAfter`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press('Backspace');
    await expectMarkdown('');
  });

  test('nothing in code is corrected, and text still is', async ({ page }) => {
    const { text, code, select } = await openCode(page, `Before\n\n${fenced('one')}`);
    await select('Before', { cursor: true });
    await expect(text).not.toHaveAttribute('autocorrect', 'off');
    await select('one', { cursor: true });
    await expect(text).toHaveAttribute('spellcheck', 'false');
    await expect(text).toHaveAttribute('autocorrect', 'off');
    await expect(text).toHaveAttribute('autocapitalize', 'off');
    await expect(code).toHaveAttribute('spellcheck', 'false');
    await select('Before', { cursor: true });
    await expect(text).not.toHaveAttribute('autocapitalize', 'off');
  });
});

test.describe('pasting', () => {
  test('puts text in as it is', async ({ page }) => {
    const { text, select, expectMarkdown, expectCalm } = await openCode(page, fenced('ab', 'js'));
    await select('a', { cursor: true });
    await paste(text, { 'text/plain': '# no\r\n  **b**', 'text/html': '<h1>no</h1><b>b</b>' });
    await expectMarkdown(fenced('a# no\n  **b**b', 'js'));
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown(fenced('ab', 'js'));
    await expectCalm();
  });

  test('lines from VS Code become a block', async ({ page }) => {
    const { text, focusEnd, expectMarkdown } = await openCode(page, 'Before');
    await focusEnd();
    await page.keyboard.press('Enter');
    await paste(text, {
      'text/plain': 'def f():\n    pass',
      'text/html': '<div>def f():</div>',
      'vscode-editor-data': '{"mode":"python"}',
    });
    await expectMarkdown(`Before\n\n${fenced('def f():\n    pass', 'python')}`);
  });
});

test.describe('turning', () => {
  test('selected paragraphs into the lines of one block, and back', async ({ page }) => {
    const { text, block, expectMarkdown, expectCalm } = await openCode(page, 'one\n\ntwo **bold**\n\nthree');
    await selectRange(page, 2, 18);
    await page.keyboard.press(`${MOD}+Alt+8`);
    await expect(block).toBeVisible();
    await expectMarkdown(fenced('one\ntwo bold\nthree'));
    await page.keyboard.press(`${MOD}+Alt+0`);
    await expect(block).toHaveCount(0);
    expect((await text.innerText()).trim().split('\n')).toEqual(['one', 'two bold', 'three']);
    await page.keyboard.press(`${MOD}+z`);
    await page.keyboard.press(`${MOD}+z`);
    await expectMarkdown('one\n\ntwo **bold**\n\nthree');
    await expectCalm();
  });

  test('a selection from text into code can be typed over', async ({ page }) => {
    const { text, expectMarkdown, expectCalm } = await openCode(page, `Before\n\n${fenced('one\ntwo', 'js')}\n\nAfter`);
    await selectRange(page, 4, 13);
    await page.keyboard.type('X');
    await expectMarkdown('BefXtwo\n\nAfter');
    await page.keyboard.press(`${MOD}+z`);
    await expect(text.locator('.rn-code code')).toHaveText('one\ntwo');
    await expectCalm();
  });
});

for (const [name, value] of [
  ['a list', '- One\n\n  ```js\n  ab\n  ```\n- Two'],
  ['a callout', '> [!NOTE]\n>\n> ```js\n> ab\n> ```'],
  ['a toggle', '> [!toggle]+ T\n>\n> ```js\n> ab\n> ```'],
]) {
  test(`the keys are the code's inside ${name}`, async ({ page }) => {
    const { text, select, markdown, expectMarkdown, expectCalm } = await openCode(page, value, {
      features: ['code', 'lists', 'callout', 'toggle'],
    });
    await select('ab', { cursor: true });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('cd');
    await expectMarkdown(value.replace(/^(.*)ab$/m, '$1ab\n$1  cd'));
    await page.keyboard.press(`${MOD}+Enter`);
    await page.keyboard.type('below');
    await expect(text.locator('.rn-code + p')).toHaveText('below');
    // Still in there with the code, not after all of it.
    expect(await markdown()).toMatch(/^(> | {2})below$/m);
    await expectCalm();
  });
}

for (const host of ['page', 'sheet', 'dialog']) {
  test(`the language is found and set, in a ${host}`, async ({ page }) => {
    const {
      text, block, language, panel, select, expectMarkdown, expectCalm,
    } = await openCode(page, fenced('def f(): pass', 'js title="a.py"'), { host });
    await select('def f', { cursor: true });
    await block.hover();
    await expect(language).toHaveText(/JavaScript/);
    await language.click();
    await expect(language).toHaveAttribute('aria-expanded', 'true');
    const search = panel.getByPlaceholder('Search languages');
    await expect(search).toBeFocused();
    await expect(panel.getByRole('option').first()).toHaveText('Plain text');
    const current = panel.getByRole('option', { name: 'JavaScript', selected: true });
    await expect(current).toBeInViewport({ ratio: 1 });
    await expect(search).toHaveAttribute('aria-activedescendant', await current.getAttribute('id'));

    await page.keyboard.press('ArrowDown');
    const next = panel.getByRole('option', { name: 'JSON' });
    await expect(next).toHaveAttribute('aria-selected', 'true');
    await expect(search).toHaveAttribute('aria-activedescendant', await next.getAttribute('id'));

    await page.keyboard.type('zzz');
    await expect(panel).toContainText('No such language');
    await search.fill('py');
    await expect(panel.getByRole('option')).toHaveText(['Python']);
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    await expect(text).toBeFocused();
    await expectMarkdown(fenced('def f(): pass', 'python title="a.py"'));
    await expect(block.locator('.hljs-keyword').first()).toHaveText('def');
    expect(await selection(page)).toMatchObject({ from: 5, to: 5 });

    await page.keyboard.press(`${MOD}+z`);
    await expect(language).toHaveText(/JavaScript/);
    await expectCalm();
  });

  test(`Escape and a press beside it close only the menu, in a ${host}`, async ({ page }) => {
    const { text, block, language, panel, expectMarkdown, expectCalm } = await openCode(page, `${fenced('a', 'js')}\n\nend`, { host });
    await block.hover();
    await language.click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(text).toBeFocused();
    await language.click();
    await expect(panel).toBeVisible();
    await language.click();
    await expect(panel).toHaveCount(0);
    await language.click();
    await expect(panel).toBeVisible();
    await page.locator('#before').click();
    await expect(panel).toHaveCount(0);
    await expect(language).toHaveAttribute('aria-expanded', 'false');
    await expectMarkdown(`${fenced('a', 'js')}\n\nend`);
    await expectCalm();
  });
}

test('a language it does not know keeps its name, until another is picked', async ({ page }) => {
  const { block, language, panel, expectMarkdown } = await openCode(page, fenced('a', 'befunge-93'));
  await block.hover();
  await expect(language).toHaveText(/befunge-93/);
  await language.click();
  await expect(panel.getByRole('option', { selected: true })).toHaveText(/befunge-93/);
  await panel.getByRole('option', { name: 'Plain text' }).click();
  await expect(language).toHaveText(/Plain text/);
  await expectMarkdown(fenced('a'));
});

test.describe('copying', () => {
  const CODE = 'if (a) {\n  b("<i>");\n}';

  test('puts the code on the clipboard, from the editor and the view', async ({ page }) => {
    await page.addInitScript(() => {
      window.copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text) => { window.copied.push(text); } },
      });
    });
    const { text, view, block, copy, select, expectCalm } = await openCode(page, fenced(CODE, 'js'), { view: 1 });
    await select('if', { cursor: true });
    await block.hover();
    await copy.click();
    await expect(block.getByRole('status')).toHaveText('Copied');
    // The writer goes on where they were.
    await expect(text).toBeFocused();
    expect(await selection(page)).toMatchObject({ from: 2, to: 2 });
    await expect(block.getByRole('status')).toHaveText('');

    const shown = view.locator('.rn-code');
    await shown.hover();
    await shown.getByRole('button', { name: 'Copy code' }).click();
    await expect(shown.getByRole('status')).toHaveText('Copied');
    expect(await page.evaluate(() => window.copied)).toEqual([CODE, CODE]);
    await expectCalm();
  });

  for (const [name, clipboard, host] of [
    ['is missing', undefined, 'page'],
    ['is missing in a dialog', undefined, 'dialog'],
    ['refuses', 'refuses', 'page'],
  ]) {
    test(`still copies when the clipboard ${name}`, async ({ page }) => {
      await page.addInitScript((kind) => {
        Object.defineProperty(navigator, 'clipboard', {
          value: kind && { writeText: () => Promise.reject(new Error('NotAllowedError')) },
        });
      }, clipboard);
      const { block, copy, select, expectMarkdown, expectCalm } = await openCode(page, `${fenced(CODE, 'js')}\n\nend`, { host });
      await select('end', { cursor: true });
      await block.hover();
      await copy.click();
      await expect(block.getByRole('status')).toHaveText('Copied');
      // Only the real clipboard can tell.
      await select('end', { cursor: true });
      await page.keyboard.press(`${MOD}+Alt+8`);
      await page.keyboard.press(`${MOD}+a`);
      await page.keyboard.press(`${MOD}+v`);
      await expectMarkdown(`${fenced(CODE, 'js')}\n\n${fenced(CODE)}`);
      await expectCalm();
    });
  }

  test('says so when nothing works, and selects the code instead', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined });
      document.execCommand = () => { throw new Error('no'); };
    });
    const { view, expectCalm } = await openCode(page, fenced(CODE, 'js'), { view: 1 });
    const shown = view.locator('.rn-code');
    await shown.hover();
    await shown.getByRole('button', { name: 'Copy code' }).click();
    await expect(shown.getByRole('status')).toHaveText('Could not copy');
    expect(await page.evaluate(() => window.getSelection().toString().trim())).toBe(CODE);
    await expectCalm();
  });
});

test.describe('the look', () => {
  test('is the same in the view and the editor', async ({ page }) => {
    const value = `Text\n\n${fenced(`/** a */\n${LONG}`, 'js')}\n\n> ${fenced('a\n\n b').replace(/\n/g, '\n> ')}\n\n${'```\n```'}\n\nend`;
    const { text, view } = await openCode(page, value, { view: 1 });
    await expect(text.locator('.hljs-comment')).toHaveCount(1);
    await expect(view.locator('.hljs-comment')).toHaveCount(1);
    for (const selector of ['.rn-code', '.rn-code pre', '.rn-code code']) {
      const written = await text.locator(selector).all();
      const shown = await view.locator(selector).all();
      expect(written).toHaveLength(3);
      expect(shown).toHaveLength(3);
      for (const [i, element] of written.entries()) {
        expect(await typography(shown[i])).toEqual(await typography(element));
        const [a, b] = [await element.boundingBox(), await shown[i].boundingBox()];
        expect(b.height).toBeCloseTo(a.height, 0);
        expect(b.width).toBeCloseTo(a.width, 0);
      }
    }
    expect(await typography(view.locator('.hljs-string').first()))
      .toEqual(await typography(text.locator('.hljs-string').first()));
  });

  test('long lines scroll in their block and the bar stays', async ({ page }) => {
    const { text, view, select } = await openCode(page, fenced(LONG, 'js'), { view: 1 });
    expect(await pageScrollsSideways(page)).toBe(false);
    for (const root of [text, view]) {
      const pre = root.locator('pre');
      const bar = root.locator('.rn-code__bar');
      const before = await bar.boundingBox();
      await pre.hover();
      await page.mouse.wheel(300, 0);
      await expect.poll(() => pre.evaluate(element => element.scrollLeft)).toBeGreaterThan(200);
      expect(await bar.boundingBox()).toEqual(before);
    }
    // Typing at the far end follows the cursor, inside the block again.
    await text.locator('pre').evaluate((element) => { element.scrollLeft = 0; });
    await select("';", { cursor: true });
    await page.keyboard.type(' // end');
    await expect.poll(() => text.locator('pre').evaluate(element => element.scrollLeft)).toBeGreaterThan(200);
    expect(await pageScrollsSideways(page)).toBe(false);
  });

  test('the bar shows on hover, to the keyboard, and while an empty block has the cursor', async ({ page }) => {
    const { text, view } = await openCode(page, `${fenced('a', 'js')}\n\n${'```\n```'}\n\nend`, { view: 1 });
    const bars = text.locator('.rn-code__bar');
    await expect(bars.first()).toHaveCSS('opacity', '0');
    await expect(bars.nth(1)).toHaveCSS('opacity', '0');
    await text.locator('code').nth(1).click();
    await page.locator('#before').hover();
    await expect(bars.nth(1)).toHaveCSS('opacity', '1');
    await page.keyboard.type('x');
    await expect(bars.nth(1)).toHaveCSS('opacity', '0');
    await text.locator('.rn-code').first().hover();
    await expect(bars.first()).toHaveCSS('opacity', '1');

    const bar = view.locator('.rn-code__bar').first();
    await expect(bar).toHaveCSS('opacity', '0');
    await bar.getByRole('button').focus();
    await expect(bar).toHaveCSS('opacity', '1');
  });
});

test('code is shown, never run', async ({ page }) => {
  const evil = '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>';
  const info = 'x"onmouseover="window.hacked=1"><img/src/onerror=window.hacked=1>';
  const { text, view, expectCalm } = await openCode(page, `${fenced(evil, 'html')}\n\n${fenced(evil, info)}`, { view: 1 });
  for (const root of [text, view]) {
    await expect(root.locator('.rn-code').first().locator('.hljs-name').first()).toHaveText('img');
    await expect(root.locator('code').first()).toContainText(evil);
    await expect(root.locator('code').nth(1)).toContainText(evil);
    await expect(root.locator('img, script, [onmouseover]')).toHaveCount(0);
    await root.locator('.rn-code').nth(1).hover();
  }
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  await expectCalm();
});
