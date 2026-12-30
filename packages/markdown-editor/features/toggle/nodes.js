import { Node } from '@tiptap/core';

/** What the text is inside of is kept when all of the text is pasted over. */
const definingAsContext = name => extension => (
  extension.name === name ? { definingAsContext: true } : {}
);

/** A button in the text that leaves the cursor and the keyboard where they are. */
function button(className, press) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.contentEditable = 'false';
  element.addEventListener('mousedown', event => event.preventDefault());
  element.addEventListener('click', (event) => {
    event.preventDefault();
    press();
  });
  return element;
}

class ToggleView {
  constructor({ node, editor, getPos }) {
    this.dom = document.createElement('div');
    this.dom.className = 'rn-md-toggle';
    this.contentDOM = document.createElement('div');
    this.contentDOM.className = 'rn-md-toggle__content';

    this.arrow = button('rn-md-toggle__arrow', () => (
      editor.commands.openToggle(getPos(), !this.node.attrs.open)
    ));
    const glyph = document.createElement('span');
    glyph.className = 'rn-md-icon';
    glyph.textContent = 'arrow_right';
    this.arrow.append(glyph);
    // Mod-Enter in the title does the same, so Tab has no need to stop here.
    this.arrow.tabIndex = -1;

    this.empty = button('rn-md-toggle__empty', () => (
      editor.chain().focus().fillToggle(getPos()).run()
    ));
    this.empty.textContent = 'Empty. Click to add something.';

    this.dom.append(this.arrow, this.contentDOM, this.empty);
    this.draw(node);
  }

  draw(node) {
    const { open } = node.attrs;
    this.node = node;
    this.dom.classList.toggle('rn-md-toggle--open', open);
    this.arrow.setAttribute('aria-expanded', String(open));
    this.arrow.setAttribute('aria-label', open ? 'Close toggle' : 'Open toggle');
    this.empty.hidden = !open || node.childCount > 1;
  }

  update(node) {
    if (node.type !== this.node.type) return false;
    this.draw(node);
    return true;
  }

  stopEvent(event) {
    return this.arrow.contains(event.target) || this.empty.contains(event.target);
  }

  ignoreMutation(mutation) {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}

export const Toggle = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'toggleTitle block*',
  extendNodeSchema: definingAsContext('toggle'),

  addAttributes: () => ({
    open: {
      default: true,
      parseHTML: element => element.hasAttribute('open'),
      renderHTML: ({ open }) => (open ? { open: '' } : {}),
    },
  }),

  parseHTML: () => [
    { tag: 'details' },
    // Drawn by the read-only view, and not part of the text.
    { tag: '.rn-md-toggle__arrow, .rn-md-toggle__empty', ignore: true, priority: 100 },
  ],
  renderHTML: ({ HTMLAttributes }) => ['details', HTMLAttributes, 0],

  addNodeView: () => props => new ToggleView(props),
});

export const ToggleTitle = Node.create({
  name: 'toggleTitle',
  content: 'inline*',
  selectable: false,
  extendNodeSchema: definingAsContext('toggleTitle'),

  parseHTML: () => [{ tag: 'summary' }],
  renderHTML: () => ['summary', 0],

  /** Outside a <details> a <summary> means nothing, and Enter would press it. */
  addNodeView: () => () => {
    const dom = document.createElement('div');
    dom.className = 'rn-md-toggle__title';
    return { dom, contentDOM: dom };
  },
});
