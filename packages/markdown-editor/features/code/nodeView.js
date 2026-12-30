/**
 * A code block in the editor: the same elements as in the view, with the
 * language as a button. Plain DOM, and `code` is ProseMirror's to fill.
 */
import { addCopyButton } from './copy';
import { languageTitle } from './languages';

/** What phones and spellcheckers must leave alone in code. */
export const NO_CORRECTIONS = {
  spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off',
};

function make(tag, className, attributes = {}) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  Object.keys(attributes).forEach(name => element.setAttribute(name, attributes[name]));
  return element;
}

function languageButton() {
  const button = make('button', 'rn-code__button rn-code__pick', {
    type: 'button', title: 'Change language', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
  });
  const name = make('span', 'rn-code__language');
  const icon = make('span', 'rn-md-icon', { 'aria-hidden': 'true' });
  icon.textContent = 'expand_more';
  button.appendChild(name);
  button.appendChild(icon);
  return { button, name };
}

export function createNodeView({ node: first, editor, getPos }) {
  let node = first;
  const dom = make('div', 'rn-code');
  const bar = make('div', 'rn-code__bar', { contenteditable: 'false' });
  const pre = make('pre');
  const code = make('code', '', NO_CORRECTIONS);
  const { button, name } = languageButton();
  bar.appendChild(button);
  dom.appendChild(bar);
  dom.appendChild(pre);
  pre.appendChild(code);
  const removeCopy = addCopyButton(bar, {
    getCode: () => code,
    getText: () => node.textContent,
  });

  const showLanguage = () => {
    const title = languageTitle(node.attrs.language);
    name.textContent = title;
    button.setAttribute('aria-label', `Language: ${title}`);
  };

  // The cursor stays in the text, and with it a phone's keyboard.
  bar.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', () => editor.emit('openCodeLanguage', {
    anchor: button,
    getPos,
    onToggle(isOpen) {
      button.setAttribute('aria-expanded', String(isOpen));
      bar.classList.toggle('rn-code__bar--open', isOpen);
    },
  }));
  showLanguage();

  return {
    dom,
    contentDOM: code,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      showLanguage();
      return true;
    },
    stopEvent: event => bar.contains(event.target),
    ignoreMutation: ({ target }) => bar.contains(target),
    destroy: removeCopy,
  };
}
