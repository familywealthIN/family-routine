import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

function placeholderText({ features, context }) {
  const hasSlashMenu = features.names.includes('slash') && context.variant !== 'compact';
  return (args) => {
    const { node, editor } = args;
    // First, as an empty to-do is a to-do also when there is nothing else.
    const own = features.placeholders.reduce((found, fn) => found || fn(args), '');
    if (own) return own;
    if (node.type.name === 'heading') return `Heading ${node.attrs.level}`;
    if (node.type.name !== 'paragraph') return '';
    if (editor.isEmpty) return context.placeholder;
    return hasSlashMenu ? 'Type / for commands' : '';
  };
}

/**
 * What to write, in the empty block that has the cursor. Tiptap's own works
 * this out while `editor.state` is still the one before the change, and so
 * shows the hint of the block that was there.
 */
export const Placeholder = options => Extension.create({
  name: 'rnPlaceholder',

  addProseMirrorPlugins() {
    const { editor } = this;
    const textOf = placeholderText(options);
    return [new Plugin({
      props: {
        decorations({ doc, selection: { $anchor } }) {
          const node = $anchor.parent;
          if (!editor.isEditable || !node.isTextblock || node.content.size) return null;
          const pos = $anchor.before();
          return DecorationSet.create(doc, [Decoration.node(pos, pos + node.nodeSize, {
            class: 'is-empty',
            'data-placeholder': textOf({ editor, node, pos }),
          })]);
        },
      },
    })];
  },
});
