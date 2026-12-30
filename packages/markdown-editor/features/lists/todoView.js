import { BOX, boxLabel, passToNearest } from './checkbox';

/** Tiptap node view: a to-do with a real checkbox, as in the read-only view. */
export function todoView({ node: initial, view, getPos }) {
  const dom = document.createElement('li');
  const box = document.createElement('input');
  const contentDOM = document.createElement('div');
  dom.className = 'rn-md-todo';
  contentDOM.className = 'rn-md-todo__body';
  box.type = 'checkbox';
  box.className = BOX;
  box.contentEditable = 'false';
  // Tab belongs to the list, and Mod-Enter ticks from the keyboard.
  box.tabIndex = -1;
  dom.append(box, contentDOM);

  const show = ({ attrs, firstChild }) => {
    box.checked = attrs.checked;
    box.setAttribute('aria-label', boxLabel(firstChild.textBetween(0, firstChild.content.size, ' ', ' ')));
  };
  show(initial);

  // The focus stays where it was, so on a phone the keyboard does too.
  box.addEventListener('mousedown', event => event.preventDefault());
  box.addEventListener('click', event => passToNearest(event, view.dom));
  box.addEventListener('change', () => {
    view.dispatch(view.state.tr.setNodeAttribute(getPos(), 'checked', box.checked));
  });

  return {
    dom,
    contentDOM,
    update(node) {
      if (node.type !== initial.type) return false;
      show(node);
      return true;
    },
    stopEvent: event => event.target === box,
    // Only the text is the document's: a browser extension that styles the box
    // must not be read as an edit, which would drop the selection.
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
  };
}
