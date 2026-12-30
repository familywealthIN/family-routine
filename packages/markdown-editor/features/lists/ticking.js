import { BOX, passToNearest } from './checkbox';

/**
 * `source` with the to-do on `line` ticked or not, and nothing else changed.
 * The box is the first one on its line: only quote and list markers can come
 * before it. Line endings stay as they are.
 */
export function tick(source, line, checked) {
  const parts = source.split(/(\r\n|\r|\n)/);
  const at = line * 2;
  if (parts[at] === undefined) return source;
  parts[at] = parts[at].replace(/\[[ xX]\](?=\s|$)/, checked ? '[x]' : '[ ]');
  return parts.join('');
}

/** The line of the box to focus once the text is drawn again, by root. */
const refocus = new WeakMap();

/** The view's side of ticking: one `change` for each tick. */
export function mountTodos(root, options) {
  if (!options.interactive) return null;

  const line = refocus.get(root);
  refocus.delete(root);
  const again = line === undefined ? null : root.querySelector(`.${BOX}[data-line="${line}"]`);
  if (again && root.ownerDocument.activeElement === root.ownerDocument.body) {
    again.focus({ preventScroll: true });
  }

  // A host that saves first shows the result later. Until then a second tick
  // builds on the first, not on the source as it was.
  let given = options.source;
  let current = given;
  let focused = null;

  const isBox = target => target.classList.contains(BOX);
  const onClick = (event) => {
    if (isBox(event.target)) passToNearest(event, root);
  };
  const onChange = ({ target }) => {
    if (!isBox(target)) return;
    if (options.source !== given) {
      given = options.source;
      current = given;
    }
    current = tick(current, Number(target.dataset.line), target.checked);
    focused = root.ownerDocument.activeElement === target ? target : null;
    options.change(current);
  };
  // Drawing the text again also takes the focus, and some browsers say so just
  // before the box is gone. A moment later it is clear which of the two it was.
  const onFocusOut = ({ target }) => Promise.resolve().then(() => {
    if (target.isConnected) focused = null;
  });

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('focusout', onFocusOut);
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    root.removeEventListener('focusout', onFocusOut);
    if (focused && !focused.isConnected) refocus.set(root, focused.dataset.line);
  };
}
