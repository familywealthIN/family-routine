/**
 * Dragging blocks with pointer events. The browser's own drag and drop differs
 * between engines in what it draws, scrolls and allows, and fires no reliable
 * end in WebKit.
 */
import { popupHost } from '../../core/ui';
import { BlockSelection } from './BlockSelection';
import { moveBlocksTo } from './commands';
import { visibleRows } from './dom';
import { dropPlace } from './drop';
import { isItem } from './structure';

/** Further than a click wobbles. */
const THRESHOLD = 4;
/** Within this distance of its edge a scroller moves, faster nearer to it. */
const SCROLL_ZONE = 56;
const SCROLL_SPEED = 14;

/** What scrolls around `element`, innermost first, the page last. */
function scrollersOf(element) {
  const found = [];
  for (let el = element.parentElement; el && el !== document.body; el = el.parentElement) {
    if (el !== document.documentElement && /auto|scroll/.test(getComputedStyle(el).overflowY)
      && el.scrollHeight > el.clientHeight) found.push(el);
  }
  return found.concat(document.scrollingElement || document.documentElement);
}

/** Scrolls the innermost scroller that has the pointer at its edge and can. */
function scrollNear(scrollers, y) {
  return scrollers.some((element) => {
    const isPage = element === scrollers[scrollers.length - 1];
    const box = isPage ? { top: 0, bottom: window.innerHeight } : element.getBoundingClientRect();
    const top = Math.max(0, box.top) + SCROLL_ZONE;
    const bottom = Math.min(window.innerHeight, box.bottom) - SCROLL_ZONE;
    const past = y < top ? y - top : Math.max(0, y - bottom);
    if (!past) return false;
    const before = element.scrollTop;
    const share = Math.max(-1, Math.min(1, past / SCROLL_ZONE));
    element.scrollTop = before + Math.sign(share) * Math.ceil(Math.abs(share) * SCROLL_SPEED);
    return element.scrollTop !== before;
  });
}

/** A see-through copy of the blocks that goes with the pointer. */
function createGhost(view, blocks) {
  const ghost = document.createElement('div');
  ghost.className = 'rn-markdown rn-md-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  blocks.forEach((block) => {
    const element = view.nodeDOM(block.pos);
    if (!element) return;
    let copy = element.cloneNode(true);
    if (isItem(block.node)) {
      const list = element.parentElement.cloneNode(false);
      list.appendChild(copy);
      if (list.tagName === 'OL') list.start = Array.from(element.parentElement.children).indexOf(element) + 1;
      copy = list;
    }
    ghost.appendChild(copy);
  });
  // They would load and play all over again.
  ghost.querySelectorAll('iframe, video, audio').forEach(element => element.remove());
  ghost.querySelectorAll('.rn-md-selected-block')
    .forEach(element => element.classList.remove('rn-md-selected-block'));
  ghost.style.width = `${view.nodeDOM(blocks[0].pos).getBoundingClientRect().width}px`;
  popupHost(view.dom).appendChild(ghost);
  return ghost;
}

/**
 * Follows the press `event` on a grip. `select()` selects what is to be moved;
 * `startLeft` is the left edge of the block the grip belongs to.
 *
 * `onStart()` runs when it turns out to be a drag, `onPlace(place)` whenever
 * the drop place changes, null for none, and `onEnd()` last, dropped or not.
 * Returns a function that cancels.
 */
export function trackDrag(view, event, {
  startLeft, select, onStart, onPlace, onEnd,
}) {
  const grip = event.currentTarget;
  const from = { x: event.clientX, y: event.clientY };
  let at = from;
  let drag = null;
  let frame = 0;

  const locate = () => {
    if (view.state.doc !== drag.doc) return;
    const place = dropPlace(view, visibleRows(view, drag.blocks), {
      y: at.y, dx: at.x - from.x, startLeft,
    });
    drag.place = place && moveBlocksTo(place.pos)(view.state) ? place : null;
    onPlace(drag.place);
  };

  const tick = () => {
    scrollNear(drag.scrollers, at.y);
    drag.ghost.style.transform = `translate(${at.x + 12}px, ${at.y - 12}px)`;
    locate();
    frame = requestAnimationFrame(tick);
  };

  const start = () => {
    select();
    view.focus();
    const { doc, selection } = view.state;
    const { blocks } = BlockSelection.around(selection);
    drag = {
      doc, blocks, place: null, scrollers: scrollersOf(view.dom), ghost: createGhost(view, blocks),
    };
    onStart();
    tick();
  };

  const onMove = (move) => {
    at = { x: move.clientX, y: move.clientY };
    if (!drag && Math.hypot(at.x - from.x, at.y - from.y) > THRESHOLD) start();
  };

  let finish = null;
  const cancel = () => finish(false);
  const drop = () => finish(true);
  const onKeydown = (key) => {
    if (!drag || key.key !== 'Escape') return;
    key.preventDefault();
    key.stopPropagation();
    cancel();
  };
  finish = (isDrop) => {
    grip.removeEventListener('pointermove', onMove);
    grip.removeEventListener('pointerup', drop);
    grip.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', onKeydown, true);
    window.removeEventListener('blur', cancel);
    cancelAnimationFrame(frame);
    if (!drag) return;
    drag.ghost.remove();
    // Where the pointer is now, not where it was a frame ago.
    if (isDrop) locate();
    const { place, doc } = drag;
    if (isDrop && place && view.state.doc === doc) moveBlocksTo(place.pos)(view.state, view.dispatch);
    onEnd();
  };

  // The grip keeps getting the events wherever the pointer goes, and the click
  // after it too, which would otherwise be outside a dialog and close it.
  grip.setPointerCapture(event.pointerId);
  grip.addEventListener('pointermove', onMove);
  grip.addEventListener('pointerup', drop);
  grip.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', onKeydown, true);
  window.addEventListener('blur', cancel);
  return cancel;
}
