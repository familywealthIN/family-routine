import { Extension, InputRule, Node } from '@tiptap/core';
import { findWrapping } from '@tiptap/pm/transform';
import { unwrapBlock } from '../../core/commands';
import { kindOf, readKind } from './kinds';

const isCallout = node => !!node && node.type.name === 'callout';

class CalloutView {
  constructor({ node, editor, getPos }) {
    this.dom = document.createElement('div');
    this.dom.setAttribute('role', 'note');

    this.icon = document.createElement('button');
    this.icon.type = 'button';
    this.icon.contentEditable = 'false';
    this.icon.className = 'rn-md-callout__icon';
    this.icon.setAttribute('aria-haspopup', 'listbox');
    this.icon.setAttribute('aria-expanded', 'false');
    this.glyph = document.createElement('span');
    this.glyph.className = 'rn-md-icon';
    this.icon.append(this.glyph);
    // Pressing it leaves the cursor, and the keyboard of a phone, as they are.
    this.icon.addEventListener('mousedown', event => event.preventDefault());
    this.icon.addEventListener('click', (event) => {
      event.preventDefault();
      editor.emit('openCalloutMenu', { anchor: this.icon, getPos });
    });

    this.contentDOM = document.createElement('div');
    this.contentDOM.className = 'rn-md-callout__body';
    this.dom.append(this.icon, this.contentDOM);
    this.draw(node);
  }

  draw(node) {
    const { id, title, icon } = kindOf(node.attrs.kind);
    if (this.kind) this.dom.classList.remove(`rn-md-callout--${this.kind}`);
    this.dom.classList.add('rn-md-callout', `rn-md-callout--${id}`);
    this.dom.setAttribute('data-callout', id);
    this.dom.setAttribute('aria-label', title);
    this.icon.setAttribute('aria-label', `${title}. Change the kind`);
    this.glyph.textContent = icon;
    this.kind = id;
  }

  update(node) {
    if (!isCallout(node)) return false;
    if (node.attrs.kind !== this.kind) this.draw(node);
    return true;
  }

  stopEvent(event) {
    return this.icon.contains(event.target);
  }

  ignoreMutation(mutation) {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',

  /** Pasting over all of its text keeps the callout; copying a few words does not take it along. */
  extendNodeSchema: extension => (
    extension.name === 'callout' ? { definingAsContext: true } : {}
  ),

  addAttributes: () => ({
    kind: {
      default: 'note',
      parseHTML: element => kindOf(element.getAttribute('data-callout')).id,
      renderHTML: ({ kind }) => ({ 'data-callout': kind }),
    },
  }),

  parseHTML: () => [
    { tag: 'div[data-callout]' },
    // Drawn by the read-only view, and not part of the text.
    { tag: '.rn-md-callout__icon', ignore: true, priority: 100 },
  ],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes, 0],

  addNodeView: () => props => new CalloutView(props),
});

export const CalloutKeys = Extension.create({
  name: 'calloutKeys',
  // Before lists and the editor's own keys, after the menus.
  priority: 1000,

  addKeyboardShortcuts() {
    const { editor } = this;
    /** The cursor, when it is at the start of a line right inside a callout. */
    const lineStart = () => {
      const { $from, empty } = editor.state.selection;
      const isHere = empty && !$from.parentOffset && $from.parent.isTextblock
        && !$from.parent.type.spec.code && $from.depth > 1 && isCallout($from.node(-1));
      return isHere ? $from : null;
    };
    return {
      // On an empty last line the default leaves the callout. Anywhere else it
      // would cut the callout in two, and one more line is what is wanted.
      Enter: () => {
        const $from = lineStart();
        const isLast = !!$from && $from.indexAfter(-1) === $from.node(-1).childCount;
        if (!$from || $from.parent.childCount || isLast) return false;
        return editor.chain().splitBlock().scrollIntoView().run();
      },

      Backspace: () => {
        const $from = lineStart();
        if (!$from || $from.index(-1) > 0) return false;
        // Right after typing `!!! `, take that back instead.
        if (editor.can().undoInputRule()) return editor.commands.undoInputRule();
        const { tr } = editor.state;
        unwrapBlock(tr, $from.before(-1));
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
    };
  },
});

/** The quote or callout `$pos` can name the kind of, or null. */
function namedAt($pos) {
  if ($pos.depth < 2 || $pos.parent.type.name !== 'paragraph') return null;
  const box = $pos.node(-1);
  const isFirst = $pos.index(-1) === 0;
  // `> ` below a quote goes on with that quote, so the line is its last one.
  const isLast = $pos.indexAfter(-1) === box.childCount;
  return (box.type.name === 'blockquote' && (isFirst || isLast)) || (isCallout(box) && isFirst)
    ? box : null;
}

export const CalloutTyping = Extension.create({
  name: 'calloutTyping',

  addInputRules: () => [
    new InputRule({
      find: /^!!! $/,
      handler: ({ state, range }) => {
        const tr = state.tr.delete(range.from, range.to);
        const line = tr.doc.resolve(range.from).blockRange();
        const wrapping = line && findWrapping(line, state.schema.nodes.callout);
        if (!wrapping) return null;
        tr.wrap(line, wrapping);
        return undefined;
      },
    }),
    new InputRule({
      // The space, or Enter.
      find: /^\[!\w+\]\s$/,
      handler: ({ state, range, match }) => {
        const { tr } = state;
        const kind = readKind(match[0]);
        const $from = tr.doc.resolve(range.from);
        if (!kind || !namedAt($from)) return null;
        tr.delete(range.from, range.to);
        let pos = $from.before(-1);
        if ($from.index(-1) > 0) {
          tr.split($from.before());
          pos = $from.before() + 1;
        }
        tr.setNodeMarkup(pos, state.schema.nodes.callout, { kind: kind.id });
        return undefined;
      },
    }),
  ],
});
