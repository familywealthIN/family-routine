const { expect } = require('@playwright/test');

/**
 * Every word a reader sees, with how it looks and where it is, measured from
 * the first word. What the editor adds around the text, like the name of the
 * language in a list to choose from, is not text and not in here. Nor is what
 * packages/ui MarkdownField has around it, but for the label.
 */
const words = locator => locator.evaluate((root) => {
  const CHROME = 'select, button, [aria-hidden="true"], .rn-md-icon, .rn-code__bar, .rn-md-panel, .rn-mdf__toggle, .rn-mdf__stats';
  const found = {};
  let origin = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const { currentNode: node } = walker;
    const parent = node.parentElement;
    if (!parent.closest(CHROME)) {
      const style = getComputedStyle(parent);
      Array.from(node.data.matchAll(/[\w.,;]+/g)).forEach(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        // WebKit counts the end of the line above a word to the word.
        const box = Array.from(range.getClientRects()).pop();
        if (!box || !box.width) return;
        origin = origin || box;
        found[word] = {
          left: box.left - origin.left,
          top: box.top - origin.top,
          width: box.width,
          font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize}/${style.lineHeight} ${style.fontFamily}`,
          color: style.color,
          spacing: style.letterSpacing,
          line: style.textDecorationLine,
        };
      });
    }
  }
  return found;
});

/** Fonts and the picture of everything.js are there, so nothing moves any more. */
async function settled(page, ...roots) {
  await page.evaluate(() => document.fonts.ready);
  for (const root of roots) {
    await expect.poll(async () => (await root.locator('[alt="landscape"]').boundingBox()).height).toBe(100);
  }
}

/** What a reader would notice, by word: another type, or a shift of a pixel. */
function differences(shown, expected) {
  return Object.keys({ ...expected, ...shown }).reduce((all, word) => {
    const [is, was] = [shown[word] || {}, expected[word] || {}];
    const parts = Object.keys({ ...was, ...is }).filter(part => (
      typeof is[part] === 'number' && typeof was[part] === 'number'
        ? Math.abs(is[part] - was[part]) >= 1 : is[part] !== was[part]
    ));
    return parts.length
      ? [...all, `${word}: ${parts.map(part => `${part} ${is[part]}, not ${was[part]}`).join('; ')}`] : all;
  }, []);
}

module.exports = { differences, settled, words };
