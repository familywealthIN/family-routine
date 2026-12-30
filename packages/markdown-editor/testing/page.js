/**
 * Helpers for the browser specs. `open` returns the editor's text area plus
 * shorthands for what almost every spec checks.
 */
const { expect } = require('@playwright/test');

/**
 * `options`: see harness/server.js. `features: ['lists', 'slash']`, or omit for
 * all of them. With EVERYTHING=1 in the environment a spec gets all of them
 * whatever it asks for, which shows where one gets in the way of another.
 * With APP=1 the app's global styles are around it, Vuetify's among them.
 * `alone: true` is for a spec that is only true without the others, such as
 * what a menu lists; together.spec.js then has to say what is true with them.
 */
async function open(page, { features, alone, ...options } = {}) {
  const query = new URLSearchParams(options);
  if (features && (alone || !process.env.EVERYTHING)) query.set('features', features.join());
  if (process.env.APP) query.set('app', 1);
  await page.goto(`/?${query}`);
  const text = page.locator('.rn-markdown--editable');
  await expect(text).toBeVisible();

  return {
    text,
    view: page.locator('.rn-markdown--view'),
    panel: page.locator('.rn-md-panel:visible'),

    markdown: () => page.evaluate(() => window.harness.markdown),
    /** Waits until the markdown is `expected`. */
    expectMarkdown: expected => expect
      .poll(() => page.evaluate(() => window.harness.markdown)).toBe(expected),

    /** Selects `target` in the document, or puts the cursor after it. */
    async select(target, { cursor = false } = {}) {
      await page.evaluate(([wanted, collapse]) => {
        const { editor } = window.harness;
        let range = null;
        editor.state.doc.descendants((node, pos) => {
          if (range || !node.isTextblock) return !range;
          const at = node.textBetween(0, node.content.size, null, '￼').indexOf(wanted);
          if (at >= 0) range = { from: pos + 1 + at, to: pos + 1 + at + wanted.length };
          return false;
        });
        if (!range) throw new Error(`"${wanted}" is not in the document`);
        editor.chain().focus().setTextSelection(collapse ? range.to : range).run();
      }, [target, cursor]);
      await expect(text).toBeFocused();
    },

    async focusEnd() {
      await page.evaluate(() => window.harness.editor.commands.focus('end'));
      await expect(text).toBeFocused();
    },

    /** The host stayed open and nothing threw. Good last line for any spec. */
    expectCalm: async () => {
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
      expect(await page.evaluate(() => window.harness.closed)).toBe(0);
    },
  };
}

/** Command on macOS, Control elsewhere: what `Mod-` shortcuts listen for. */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

/** The computed styles that make text look the way it does. */
const typography = locator => locator.evaluate((element) => {
  const style = getComputedStyle(element);
  return ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'color',
    'marginTop', 'marginBottom']
    .reduce((all, name) => ({ ...all, [name]: style[name] }), {});
});

module.exports = { MOD, open, typography };
