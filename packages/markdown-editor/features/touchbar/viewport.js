/**
 * What the on-screen keyboard leaves of the window.
 *
 * iOS and Chrome lay the keyboard over the page: only `visualViewport` gets
 * smaller, and it can be panned over the page underneath. An Android web view
 * may shrink as a whole instead. The bottom of the visual viewport is the top
 * of the keyboard in all of them, and that is all placing the bar needs.
 */

/** Less than this is a browser's own bar coming or going, not a keyboard. */
const SMALLEST_KEYBOARD = 120;

/**
 * The tallest the window has been, by width: a web view that shrinks says
 * nothing else about its keyboard. Turning the phone starts another entry.
 */
const tallest = {};

/**
 * `top`, `bottom`, `left` and `width` of the visible part, in the coordinates
 * `position: fixed` uses; `hidden`, how much of the window's height is covered;
 * and whether that must be a keyboard.
 */
export function readViewport(win = window) {
  const { documentElement } = win.document;
  const viewport = win.visualViewport || {
    offsetTop: 0, offsetLeft: 0, width: win.innerWidth, height: win.innerHeight, scale: 1,
  };
  const windowWidth = documentElement.clientWidth || win.innerWidth;
  const windowHeight = documentElement.clientHeight || win.innerHeight;
  // Zooming in makes the viewport smaller as well; that hides nothing.
  const visible = viewport.height * (viewport.scale || 1);
  tallest[windowWidth] = Math.max(tallest[windowWidth] || 0, windowHeight, visible);
  const hidden = Math.max(0, Math.round(tallest[windowWidth] - visible));
  return {
    top: viewport.offsetTop,
    bottom: viewport.offsetTop + viewport.height,
    left: viewport.offsetLeft,
    width: viewport.width,
    height: viewport.height,
    windowWidth,
    hidden,
    keyboard: hidden >= SMALLEST_KEYBOARD,
  };
}

/** Calls `onChange(now, before)` when any of it changes. Returns the undo. */
export function watchViewport(onChange, win = window) {
  let current = readViewport(win);
  const update = () => {
    const before = current;
    current = readViewport(win);
    if (Object.keys(current).some(key => current[key] !== before[key])) onChange(current, before);
  };
  const { visualViewport } = win;
  const sources = [[win, 'resize'], [visualViewport, 'resize'], [visualViewport, 'scroll']]
    .filter(([target]) => target);
  sources.forEach(([target, name]) => target.addEventListener(name, update));
  return () => sources.forEach(([target, name]) => target.removeEventListener(name, update));
}
