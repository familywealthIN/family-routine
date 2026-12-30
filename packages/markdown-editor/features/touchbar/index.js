import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import TouchBar from './TouchBar.vue';
import './style.css';

/**
 * `editor.storage.touchbar`:
 *   height   how much the bar takes above the keyboard; 0 while it is away.
 *            Also the CSS variable `--rn-md-touchbar-height` on the page.
 *   reveal   scrolls the cursor clear of the bar; null while it is away.
 */
const TouchBarStorage = Extension.create({
  name: 'touchbar',
  addStorage: () => ({ height: 0, reveal: null }),
  addProseMirrorPlugins() {
    const { storage } = this;
    return [new Plugin({
      props: {
        handleScrollToSelection() {
          if (!storage.reveal) return false;
          storage.reveal();
          return true;
        },
      },
    })];
  },
});

/** Nothing at all where there is a real pointer. */
const TouchOnly = {
  name: 'TouchOnly',
  functional: true,
  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },
  render: (h, { props }) => (props.context.isTouch ? h(TouchBar, { props }) : null),
};

/** The phone's controls: a bar of buttons on top of the on-screen keyboard. */
export default {
  name: 'touchbar',
  extensions: ({ isTouch }) => (isTouch ? [TouchBarStorage] : []),
  ui: [TouchOnly],
};
