/**
 * Toggles: a line that opens and closes what is below it. Written as Obsidian
 * writes them, `> [!toggle]- Title`, so elsewhere they are quotes.
 *
 * Typed as `>> `, since `> ` makes a quote here; `> [!toggle]- ` works too.
 * Whether one is open is part of the text, saved as `+` or `-`. Opening one is
 * an undo step of its own, never mixed with typing.
 */
import view from './view';
import { canFollowMarker } from '../../core/markdown/markedQuotes';
import { ToggleCommands } from './commands';
import { ToggleGuard } from './guard';
import { ToggleKeys } from './keys';
import { Toggle, ToggleTitle } from './nodes';
import { ToggleTyping } from './typing';

export default {
  ...view,

  tokens: {
    toggle: { block: 'toggle', getAttrs: token => token.meta },
    toggle_title: { block: 'toggleTitle' },
  },

  nodes: {
    toggle(state, node) {
      state.wrapBlock('> ', null, node, () => state.renderContent(node));
    },

    toggleTitle(state, node, parent) {
      const marker = `[!toggle]${parent.attrs.open ? '+' : '-'}`;
      state.write(marker);
      if (node.childCount) {
        state.write(' ');
        state.renderText(node, { after: `> ${marker} ` });
      }
      state.closeBlock(node);
    },
  },

  /** Text starts right below the title, as people write it. */
  gap: (previous, node) => (
    previous.type.name === 'toggleTitle' && canFollowMarker(node) ? 1 : null
  ),

  placeholder: ({ node }) => (node.type.name === 'toggleTitle' ? 'Toggle' : ''),

  extensions: () => [Toggle, ToggleTitle, ToggleCommands, ToggleKeys, ToggleTyping, ToggleGuard],

  blocks: [
    {
      id: 'toggle',
      title: 'Toggle',
      hint: 'Hide and show what is inside',
      icon: 'arrow_right',
      keywords: ['collapse', 'details', 'fold', 'dropdown', 'accordion'],
      markdown: '>>',
      shortcut: 'Mod-Alt-7',
      order: 30,
      turnInto: true,
      matches: node => /^toggle(Title)?$/.test(node.type.name),
      command: chain => chain.setToggle(),
    },
  ],
};
