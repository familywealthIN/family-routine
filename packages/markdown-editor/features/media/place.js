/** Where things in the text are on screen, for the popups to point at. */
import { getOverflowAncestors } from '@floating-ui/dom';

/** Room for a bar above or below what it belongs to, in pixels. */
const ROOM = 56;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** The part of the window the text can show in: scrollers cut off the rest. */
function visibleArea(element) {
  return getOverflowAncestors(element)
    .filter(each => each instanceof Element && each !== document.body && each !== document.documentElement)
    .map(each => each.getBoundingClientRect())
    .reduce((area, { top, bottom }) => ({
      top: Math.max(area.top, top), bottom: Math.min(area.bottom, bottom),
    }), { top: 0, bottom: window.innerHeight });
}

function rectOf({
  left, right, top, bottom,
}) {
  return {
    x: left, y: top, left, right, top, bottom, width: right - left, height: bottom - top,
  };
}

/** The visible part of a node that may be taller than the window. */
export function nodeAnchor(view, pos) {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof Element)) return null;
  return {
    contextElement: dom,
    getBoundingClientRect() {
      const box = dom.getBoundingClientRect();
      const area = visibleArea(dom);
      const fills = box.top < area.top + ROOM && box.bottom > area.bottom - ROOM;
      const top = clamp(box.top, area.top, area.bottom);
      // No room beside it, so the bar goes on it, at the top of what shows.
      return rectOf({
        left: box.left, right: box.right, top, bottom: fills ? top + 1 : clamp(box.bottom, area.top, area.bottom),
      });
    },
  };
}

/** The line the cursor is on. */
export const cursorAnchor = view => ({
  contextElement: view.dom,
  getBoundingClientRect() {
    const { selection } = view.state;
    if (selection.node) {
      const dom = view.nodeDOM(selection.from);
      if (dom instanceof Element) return dom.getBoundingClientRect();
    }
    return rectOf(view.coordsAtPos(selection.to));
  },
});
