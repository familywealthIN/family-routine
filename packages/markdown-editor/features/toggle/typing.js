import { Extension, InputRule } from '@tiptap/core';
import { liftTarget } from '@tiptap/pm/transform';
import { makeToggle } from './structure';

/** `>> `, because `> ` makes a quote. */
const TYPED = /^>> $/;
/** What the markdown says, typed in the quote that `> ` just made. */
const MARKER = /^\[!toggle\]([-+])\s$/i;

export const ToggleTyping = Extension.create({
  name: 'toggleTyping',

  addInputRules: () => [
    new InputRule({
      find: TYPED,
      handler: ({ state, range }) => {
        const tr = state.tr.delete(range.from, range.to);
        return makeToggle(tr) ? undefined : null;
      },
    }),
    new InputRule({
      find: MARKER,
      handler: ({ state, range, match }) => {
        const { tr } = state;
        const $from = tr.doc.resolve(range.from);
        if ($from.parent.type.name !== 'paragraph'
          || $from.node(-1).type.name !== 'blockquote') return null;
        tr.delete(range.from, range.to);
        const line = tr.doc.resolve(range.from).blockRange();
        const target = liftTarget(line);
        if (target === null) return null;
        tr.lift(line, target);
        return makeToggle(tr, { open: match[1] === '+' }) ? undefined : null;
      },
    }),
  ],
});
