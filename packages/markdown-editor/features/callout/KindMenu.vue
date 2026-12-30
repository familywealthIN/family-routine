<!--
  The kinds of a callout, opened by its icon. The focus stays where it was, so
  the menu takes its keys from the page while it is open.
-->
<template>
  <floating-panel
    :open="open"
    :anchor="anchor"
    :editor="editor"
    role="presentation"
    panel-class="rn-md-callout-kinds"
    testid="callout-kinds"
    @close="close"
  >
    <menu-list
      ref="list"
      :items="items"
      label="Kind of callout"
      @select="choose"
    />
  </floating-panel>
</template>

<script>
import { closeHistory } from '@tiptap/pm/history';
import { FloatingPanel, MenuList } from '../../core/ui';
import { kinds } from './kinds';

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta'];

export default {
  name: 'KindMenu',
  components: { FloatingPanel, MenuList },

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, default: null },
  },

  data: () => ({ open: false, kind: '' }),

  computed: {
    items() {
      return kinds.map(({ id, title, icon }) => ({
        id, title, icon, active: id === this.kind,
      }));
    },
  },

  created() {
    this.editor.on('openCalloutMenu', this.show);
    this.editor.on('transaction', this.follow);
  },

  beforeDestroy() {
    this.close();
    this.editor.off('openCalloutMenu', this.show);
    this.editor.off('transaction', this.follow);
  },

  methods: {
    anchor() {
      return this.target.anchor;
    },

    show(target) {
      const isSame = this.open && this.target.anchor === target.anchor;
      this.close();
      // Pressing the icon again is the way to close it.
      if (isSame) return;
      this.target = target;
      this.kind = this.editor.state.doc.nodeAt(target.getPos()).attrs.kind;
      this.open = true;
      // Start from the kind it is, so that one arrow key is one kind away.
      this.$nextTick(() => {
        if (this.open) this.$refs.list.move(kinds.findIndex(({ id }) => id === this.kind));
      });
      target.anchor.setAttribute('aria-expanded', 'true');
      document.addEventListener('keydown', this.onKeydown, true);
    },

    close() {
      if (!this.open) return;
      this.open = false;
      this.target.anchor.setAttribute('aria-expanded', 'false');
      document.removeEventListener('keydown', this.onKeydown, true);
    },

    /** The callout can go while its menu is open, by undo or from elsewhere. */
    follow() {
      if (this.open && !this.target.anchor.isConnected) this.close();
    },

    onKeydown(event) {
      if (event.key === 'Escape' || MODIFIERS.includes(event.key)) return;
      if (this.$refs.list.handleKey(event)) event.stopPropagation();
      // Any other key is writing, not choosing.
      else this.close();
    },

    choose({ id }) {
      const pos = this.target.getPos();
      this.close();
      if (id === this.kind) return;
      this.editor.view.dispatch(closeHistory(
        this.editor.state.tr.setNodeAttribute(pos, 'kind', id),
      ));
    },
  },
};
</script>
