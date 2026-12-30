/**
 * Callouts: a note that stands out, in GitHub's syntax for alerts,
 * `> [!NOTE]`. Its icon is a button that changes the kind.
 *
 * Typed as `!!! `, or as `[!tip] ` in the quote that `> ` makes.
 */
import view from './view';
import { canFollowMarker } from '../../core/markdown/markedQuotes';
import { Callout, CalloutKeys, CalloutTyping } from './nodes';
import KindMenu from './KindMenu.vue';

const isBlank = node => node.type.name === 'paragraph' && !node.childCount;

export default {
  ...view,

  tokens: {
    callout: { block: 'callout', getAttrs: token => token.meta },
  },

  nodes: {
    callout(state, node) {
      state.wrapBlock('> ', null, node, () => {
        state.write(`[!${node.attrs.kind.toUpperCase()}]`);
        state.closeBlock(node);
        const first = node.content.content.find(child => !isBlank(child));
        if (!first) return;
        // Text starts right below the name, as people write it.
        if (canFollowMarker(first)) state.flushClose(1);
        state.renderContent(node);
      });
    },
  },

  extensions: () => [Callout, CalloutKeys, CalloutTyping],

  ui: [KindMenu],

  blocks: [
    {
      id: 'callout',
      title: 'Callout',
      hint: 'Make a note stand out',
      icon: 'lightbulb',
      keywords: ['note', 'tip', 'important', 'warning', 'caution', 'info', 'alert', 'box'],
      markdown: '> [!NOTE]',
      shortcut: 'Mod-Alt-9',
      order: 55,
      turnInto: true,
      matches: node => node.type.name === 'callout',
      command: chain => chain.wrapIn('callout'),
    },
  ],
};
