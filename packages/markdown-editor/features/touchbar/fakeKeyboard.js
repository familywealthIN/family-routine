/**
 * Test helper: an on-screen keyboard for browsers that have none. Call before
 * the page opens. It covers the bottom of the window, as on iOS and in Chrome:
 * `visualViewport` shrinks and the page keeps its size. A drawing of it is on
 * the page, so that a test, or a picture, can see what it hides.
 *
 * With `ios` it also does what only a real iPhone does: the page is panned to
 * bring the cursor above the keyboard, and from then on rectangles count from
 * the top of what is visible, while `position: fixed` still does not.
 */
async function fakeKeyboard(page, { ios = false } = {}) {
  await page.addInitScript((isIos) => {
    const viewport = new EventTarget();
    let covered = 0;
    let offsetTop = 0;
    Object.defineProperties(viewport, {
      width: { get: () => window.innerWidth },
      height: { get: () => window.innerHeight - covered },
      offsetTop: { get: () => offsetTop },
      offsetLeft: { get: () => 0 },
      scale: { get: () => 1 },
    });
    Object.defineProperty(window, 'visualViewport', { value: viewport });
    const drawing = document.createElement('div');
    drawing.style.cssText = 'position:fixed;left:0;right:0;z-index:99999;background:#cfd3da;pointer-events:none';
    const draw = () => {
      if (!drawing.parentNode) document.documentElement.appendChild(drawing);
      drawing.style.top = `${viewport.offsetTop + viewport.height}px`;
      drawing.style.height = `${covered}px`;
    };
    if (isIos) {
      const moved = ({
        x, y, width, height,
      }) => new DOMRect(x, y - offsetTop, width, height);
      [Element.prototype, Range.prototype].forEach((prototype) => {
        const { getBoundingClientRect, getClientRects } = prototype;
        Object.assign(prototype, {
          getBoundingClientRect() { return moved(getBoundingClientRect.call(this)); },
          getClientRects() { return Array.from(getClientRects.call(this), moved); },
        });
      });
    }
    /** How far iOS pans the page when the keyboard comes up. */
    const panned = () => {
      const { state, view } = window.harness.editor;
      const caret = view.coordsAtPos(state.selection.head, 1).bottom + offsetTop;
      return Math.max(0, Math.min(covered, Math.round(caret - viewport.height + 9)));
    };
    window.fakeKeyboard = {
      /** What the keyboard leaves of the screen, as rectangles count. */
      visible() {
        const top = isIos ? 0 : offsetTop;
        return { top, bottom: top + viewport.height, width: viewport.width };
      },
      cover(height) {
        covered = height;
        if (!height) offsetTop = 0;
        else if (isIos) offsetTop = panned();
        draw();
        viewport.dispatchEvent(new Event('resize'));
      },
      pan(top) {
        offsetTop = top;
        draw();
        viewport.dispatchEvent(new Event('scroll'));
      },
    };
    window.addEventListener('resize', () => viewport.dispatchEvent(new Event('resize')));
  }, ios);
  return {
    open: height => page.evaluate(covered => window.fakeKeyboard.cover(covered), height),
    close: () => page.evaluate(() => window.fakeKeyboard.cover(0)),
    /** Moves the visible part down over the page, as iOS does by itself. */
    pan: top => page.evaluate(offset => window.fakeKeyboard.pan(offset), top),
  };
}

module.exports = { fakeKeyboard };
