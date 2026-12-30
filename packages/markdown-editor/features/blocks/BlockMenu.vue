<!--
  What can be done to the selected blocks. Opened by the grip, by Mod-/ and by
  the editor event `openBlockMenu` with `{ pos, anchor }`, both optional: the
  block at `pos` instead of the ones the cursor is in, and an element to open at
  instead of the block. Typing filters it.
-->
<template>
  <floating-panel
    ref="panel"
    :open="isOpen"
    :anchor="anchor"
    :editor="editor"
    :max-height="420"
    label="Block options"
    panel-class="rn-md-block-menu"
    testid="block-menu"
    @close="onClose"
  >
    <div
      v-if="!context.isTouch || page === 'turn'"
      class="rn-md-block-menu__head"
    >
      <button
        v-if="page === 'turn'"
        type="button"
        tabindex="-1"
        class="rn-md-button rn-md-block-menu__back"
        aria-label="Back"
        @click="show('main')"
      >
        <menu-icon icon="arrow_back" />
      </button>
      <input
        v-if="!context.isTouch"
        ref="field"
        v-model="query"
        class="rn-md-field"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-expanded="true"
        :aria-label="placeholder"
        :aria-activedescendant="currentId"
        :placeholder="placeholder"
        @keydown="onKeydown"
      >
      <span
        v-else-if="page === 'turn'"
        class="rn-md-block-menu__title"
      >Turn into</span>
    </div>
    <menu-list
      ref="list"
      :items="items"
      :label="page === 'turn' ? 'Turn into' : 'Block options'"
      @select="pick"
    />
  </floating-panel>
</template>

<script>
import {
  FloatingPanel, MenuIcon, MenuList, followEditor,
} from '../../core/ui';
import { BlockSelection } from './BlockSelection';
import { copyText, toMarkdown, turnBlocksInto } from './actions';
import {
  addLine, deleteBlocks, duplicateBlocks, editText, moveDown, moveUp, selectBlocks, selectForMenu,
} from './commands';
import { firstLine } from './dom';
import { blocksKey } from './extension';
import { menuItems } from './menuItems';

/** Long enough to read "Copied". */
const NOTICE = 700;

export default {
  name: 'BlockMenu',
  components: { FloatingPanel, MenuIcon, MenuList },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    isOpen: false,
    anchor: null,
    /** 'main', or 'turn' for the kinds. */
    page: 'main',
    query: '',
    /** Says how copying went, in place of the row's title. */
    notice: '',
    currentId: '',
  }),

  computed: {
    placeholder() {
      return this.page === 'turn' ? 'Turn into' : 'Search actions';
    },
    items() {
      if (!this.isOpen) return [];
      const items = menuItems({
        state: this.state,
        kinds: this.context.blocks,
        query: this.query,
        page: this.page,
        isTouch: this.context.isTouch,
      });
      return this.notice
        ? items.map(item => (item.id === 'copy' ? { ...item, title: this.notice, active: true } : item))
        : items;
    },
  },

  watch: {
    // The blocks went away under the menu, or something else was selected.
    state({ selection }) {
      if (this.isOpen && !(selection instanceof BlockSelection)) this.close({ refocus: false });
    },
  },

  created() {
    this.editor.on('openBlockMenu', this.open);
  },

  beforeDestroy() {
    clearTimeout(this.timer);
    this.editor.off('openBlockMenu', this.open);
  },

  updated() {
    // The list knows its current row only once it is drawn.
    const { list } = this.$refs;
    this.currentId = list ? list.currentId : '';
  },

  methods: {
    open({ pos, anchor } = {}) {
      if (this.isOpen) {
        this.close();
        return;
      }
      const { view } = this.editor;
      // Asked for from the text, that is where one wants to be afterwards.
      this.returnsToText = !anchor && !(view.state.selection instanceof BlockSelection);
      if (pos === undefined || pos === null) selectBlocks(view.state, view.dispatch);
      else selectForMenu(pos)(view.state, view.dispatch);
      this.anchor = anchor ? () => anchor : this.blockAnchor;
      this.setOpen(true);
      this.show('main');
    },

    /** The first line of the selected blocks, for the panel to open at. */
    blockAnchor() {
      const { view } = this.editor;
      return {
        contextElement: view.dom,
        getBoundingClientRect: () => {
          const { blocks } = BlockSelection.around(view.state.selection);
          const { top, bottom } = firstLine(view, blocks[0]);
          const { left } = view.nodeDOM(blocks[0].pos).getBoundingClientRect();
          return new DOMRect(left, top, 0, bottom - top);
        },
      };
    },

    setOpen(isOpen) {
      const { view, state } = this.editor;
      this.isOpen = isOpen;
      this.notice = '';
      clearTimeout(this.timer);
      view.dispatch(state.tr.setMeta(blocksKey, { isMenuOpen: isOpen }));
    },

    show(page) {
      this.page = page;
      this.query = '';
      this.$nextTick(() => {
        const { panel, field } = this.$refs;
        // Focusing it before it has a place would scroll the page to it.
        panel.reposition().then(() => {
          if (field && this.isOpen) field.focus({ preventScroll: true });
        });
      });
    },

    close({ refocus = true } = {}) {
      if (!this.isOpen) return;
      this.setOpen(false);
      if (!refocus) return;
      const { view } = this.editor;
      if (this.returnsToText) editText(view.state, view.dispatch);
      view.focus();
    },

    onClose(reason) {
      this.close({ refocus: reason === 'escape' });
    },

    onKeydown(event) {
      if (event.isComposing) return;
      const isEmpty = !this.query;
      const isMod = event.metaKey || event.ctrlKey;
      const run = {
        d: isMod && duplicateBlocks,
        '/': isMod && (() => this.close()),
        ArrowUp: isMod && event.shiftKey && moveUp,
        ArrowDown: isMod && event.shiftKey && moveDown,
        Delete: isEmpty && this.page === 'main' && deleteBlocks,
        ArrowLeft: isEmpty && this.page === 'turn' && (() => this.show('main')),
        Backspace: isEmpty && this.page === 'turn' && (() => this.show('main')),
        ArrowRight: isEmpty && this.page === 'main' && this.isTurnCurrent() && (() => this.show('turn')),
      }[event.key];
      if (!run) {
        this.$refs.list.handleKey(event);
        return;
      }
      event.preventDefault();
      if ([duplicateBlocks, moveUp, moveDown, deleteBlocks].includes(run)) this.runCommand(run);
      else run();
    },

    isTurnCurrent() {
      const { list } = this.$refs;
      return this.items[list.current] && this.items[list.current].id === 'turn';
    },

    runCommand(command) {
      const { view } = this.editor;
      // Closed first: the menu follows the selection, which the command moves.
      this.setOpen(false);
      command(view.state, view.dispatch);
      if (this.returnsToText) editText(view.state, view.dispatch);
      view.focus();
    },

    pick(item) {
      if (item.id === 'turn') this.show('turn');
      else if (item.id === 'copy') this.copy();
      else if (item.id === 'add') this.add();
      else if (item.kind) this.runCommand(() => turnBlocksInto(this.editor, item.kind));
      else this.runCommand(item.command);
    },

    add() {
      const { view } = this.editor;
      const { blocks } = BlockSelection.around(view.state.selection);
      this.setOpen(false);
      addLine(blocks[blocks.length - 1].pos)(view.state, view.dispatch);
      view.focus();
      this.editor.emit('openBlocks');
    },

    copy() {
      copyText(toMarkdown(this.editor)).then(() => 'Copied', () => 'Could not copy').then((notice) => {
        if (!this.isOpen) return;
        this.notice = notice;
        this.timer = setTimeout(() => this.close(), NOTICE);
      });
    },
  },
};
</script>
