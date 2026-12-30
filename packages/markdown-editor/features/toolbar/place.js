/** Where the selected text is on screen, for the bar and the cards to point at. */
import { getOverflowAncestors } from '@floating-ui/dom';
import { AllSelection, Selection } from '@tiptap/pm/state';

/** What a panel keeps clear of the text and of the window's edge, in pixels. */
const GAPS = 16;

/** The part of the window the text can show in: scrollers cut off the rest. */
function visibleArea(element) {
  return getOverflowAncestors(element)
    .filter(each => each instanceof Element && each !== document.body && each !== document.documentElement)
    .map(each => each.getBoundingClientRect())
    .reduce((area, { top, bottom }) => ({
      top: Math.max(area.top, top), bottom: Math.min(area.bottom, bottom),
    }), { top: 0, bottom: window.innerHeight });
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** The first and last position of a selection that text can be at. */
export function endsOf(selection) {
  const { doc } = selection.$from;
  return selection instanceof AllSelection
    ? { from: Selection.atStart(doc).from, to: Selection.atEnd(doc).to }
    : { from: selection.from, to: selection.to };
}

function rangeRect(view, { from, to }, room) {
  const start = view.coordsAtPos(from, from < to ? 1 : -1);
  const end = view.coordsAtPos(to, -1);
  const area = visibleArea(view.dom);
  const oneLine = end.top < start.bottom;
  let top = clamp(Math.min(start.top, end.top), area.top, area.bottom);
  let bottom = clamp(Math.max(start.bottom, end.bottom), area.top, area.bottom);
  if (top < room && bottom > window.innerHeight - room) {
    // The text fills the window, so there is nowhere beside it: at its top.
    top = area.top + 1;
    bottom = top;
  }
  const { left } = start;
  const right = oneLine ? Math.max(left, end.right) : left;
  return {
    x: left, y: top, left, right, top, bottom, width: right - left, height: bottom - top,
  };
}

/** What `panel`, a FloatingPanel, points at: the text between two positions. */
export const rangeAnchor = (view, range, panel) => ({
  contextElement: view.dom,
  getBoundingClientRect: () => rangeRect(view, range, panel.$refs.panel.offsetHeight + GAPS),
});
