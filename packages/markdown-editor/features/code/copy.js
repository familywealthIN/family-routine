/** The copy button of a code block, the same one in the view and the editor. */
import { popupHost } from '../../core/ui/host';

/** Long enough to read "Copied". */
const NOTICE = 1600;

/** The way from before the clipboard API, which needs https and permission. */
function copyWithField(text, near) {
  const field = document.createElement('textarea');
  const focused = document.activeElement;
  field.value = text;
  field.readOnly = true;
  field.setAttribute('aria-hidden', 'true');
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  // Inside the dialog, if there is one: it takes the focus back otherwise.
  popupHost(near).appendChild(field);
  let copied = false;
  try {
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, text.length);
    copied = document.execCommand('copy');
  } catch (error) {
    copied = false;
  }
  field.remove();
  if (focused && focused.focus) focused.focus({ preventScroll: true });
  return copied;
}

/** Resolves to whether `text` is on the clipboard. Never rejects. */
export function copyText(text, near) {
  const fallback = () => copyWithField(text, near);
  try {
    // Missing in some web views, and there but refused in others.
    return navigator.clipboard.writeText(text).then(() => true, fallback);
  } catch (error) {
    return Promise.resolve(fallback());
  }
}

function make(tag, className, attributes = {}) {
  const element = document.createElement(tag);
  element.className = className;
  Object.keys(attributes).forEach(name => element.setAttribute(name, attributes[name]));
  return element;
}

/**
 * Adds the button to `bar`. `getCode` returns the element the code is in and
 * `getText` its text. Returns a function that takes the button away again.
 */
export function addCopyButton(bar, { getCode, getText }) {
  // Read out when it changes, so it is in the page before it says anything.
  const notice = make('span', 'rn-code__notice', { role: 'status' });
  const button = make('button', 'rn-code__button rn-code__copy', {
    type: 'button', 'aria-label': 'Copy code', title: 'Copy code',
  });
  const icon = make('span', 'rn-md-icon', { 'aria-hidden': 'true' });
  button.appendChild(icon);
  bar.appendChild(notice);
  bar.appendChild(button);
  let timer = null;

  const show = (name, text) => {
    icon.textContent = name;
    notice.textContent = text;
    bar.classList.toggle('rn-code__bar--noticing', !!text);
  };
  const rest = () => show('content_copy', '');

  button.addEventListener('click', (event) => {
    // Around a description, a click often means "edit this".
    event.stopPropagation();
    copyText(getText(), bar).then((copied) => {
      if (!button.isConnected) return;
      // Selected, so that the person's own way of copying works.
      if (!copied) window.getSelection().selectAllChildren(getCode());
      show(copied ? 'check' : 'content_copy', copied ? 'Copied' : 'Could not copy');
      clearTimeout(timer);
      timer = setTimeout(rest, NOTICE);
    });
  });

  rest();
  return () => {
    clearTimeout(timer);
    notice.remove();
    button.remove();
  };
}
