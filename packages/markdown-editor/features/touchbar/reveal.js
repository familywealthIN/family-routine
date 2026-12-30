/**
 * Scrolling the line being typed clear of the keyboard and the bar.
 *
 * ProseMirror's own version knows neither: it stops at the first `fixed`
 * ancestor, so in a sheet it never looks at the window, and it forgets that
 * the visual viewport may be panned.
 */
import { NodeSelection } from '@tiptap/pm/state';

/** Between the line and the bar, or the edge of the box it scrolls in. */
const GAP = 8;

const isPage = scroller => scroller === document.scrollingElement;

/** Everything that scrolls around `element`, nearest first. */
function scrollersAround(element) {
  const found = [];
  let node = element;
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflowX, overflowY, position } = window.getComputedStyle(node);
    if (/auto|scroll|overlay/.test(overflowX + overflowY)) found.push(node);
    // The page scrolls behind a fixed box, not with it.
    if (position === 'fixed') return found;
    node = position === 'absolute' ? node.offsetParent : node.parentElement;
  }
  return found.concat(document.scrollingElement || []);
}

/** The part of a scroller its content shows through. */
function insideOf(scroller) {
  const box = scroller.getBoundingClientRect();
  const top = box.top + scroller.clientTop;
  const left = box.left + scroller.clientLeft;
  return {
    top, left, bottom: top + scroller.clientHeight, right: left + scroller.clientWidth,
  };
}

/** Scrolls by as much of `x` and `y` as there is, and moves `rect` along. */
function scrollBy(scroller, rect, x, y) {
  if (!x && !y) return;
  const { scrollLeft, scrollTop } = scroller;
  if (x) scroller.scrollLeft = scrollLeft + x;
  if (y) scroller.scrollTop = scrollTop + y;
  const movedX = scroller.scrollLeft - scrollLeft;
  const movedY = scroller.scrollTop - scrollTop;
  rect.left -= movedX;
  rect.right -= movedX;
  rect.top -= movedY;
  rect.bottom -= movedY;
}

/**
 * How far `from`..`to` has to move to be inside `start`..`end` with a gap to
 * spare; 0 if it is. When it does not fit, its start is what counts.
 */
function distanceInto(from, to, start, end) {
  const fromStart = from - start - GAP;
  if (fromStart < 0) return fromStart;
  return Math.max(0, Math.min(to - end + GAP, fromStart));
}

/** Where the cursor, or the selected block, is on screen. */
export function cursorRect(view) {
  const { selection } = view.state;
  const node = selection instanceof NodeSelection && view.nodeDOM(selection.from);
  const {
    top, bottom, left, right,
  } = node && node.getBoundingClientRect
    ? node.getBoundingClientRect()
    : view.coordsAtPos(selection.head, 1);
  return {
    top, bottom, left, right,
  };
}

export const isWithin = (rect, { top, bottom }) => rect.top >= top && rect.bottom <= bottom;

/**
 * Scrolls whatever it takes, and no more, to get `rect` between `top` and
 * `bottom`. Returns how much of it is still below `bottom` because everything
 * is scrolled to its end.
 */
export function scrollBetween(element, rect, { top, bottom }) {
  const scrollers = scrollersAround(element);
  // First what ProseMirror does: into view inside every box around it.
  scrollers.filter(scroller => !isPage(scroller)).forEach((scroller) => {
    const box = insideOf(scroller);
    scrollBy(
      scroller,
      rect,
      distanceInto(rect.left, rect.right, box.left, box.right),
      distanceInto(rect.top, rect.bottom, box.top, box.bottom),
    );
  });
  // Then clear of the bar, outermost first: moving a small editor as a whole
  // shows more of it than scrolling its text away inside it.
  scrollers.reverse().forEach((scroller) => {
    let y = distanceInto(rect.top, rect.bottom, top, bottom);
    if (y && !isPage(scroller)) {
      // Not out of the box it was just scrolled into.
      const box = insideOf(scroller);
      y = y > 0
        ? Math.min(y, Math.max(0, rect.top - box.top))
        : Math.max(y, Math.min(0, rect.bottom - box.bottom));
    }
    scrollBy(scroller, rect, 0, y);
  });
  return Math.max(0, distanceInto(rect.top, rect.bottom, top, bottom));
}
