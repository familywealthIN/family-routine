<!--
  The two buttons beside the block under the pointer: add a line, and the grip
  that opens the block's menu or drags it. Where the host leaves no room for
  both, the grip alone; its menu can add a line too. They lie over the text area
  in a layer that clips, so they can never make anything scroll.
-->
<template>
  <div
    v-if="!context.isTouch"
    class="rn-md-handle-layer"
    contenteditable="false"
  >
    <div
      v-show="pos !== null"
      class="rn-md-handle"
      :class="{ 'rn-md-handle--dragging': isDragging }"
      :style="{ left: `${left}px`, top: `${top}px`, width: `${width}px` }"
      data-testid="block-handle"
      @mousedown.prevent
    >
      <button
        v-if="!isNarrow"
        type="button"
        tabindex="-1"
        class="rn-md-handle__button"
        aria-label="Add a line below"
        :title="`Add below, ${altKey}-click to add above`"
        @click="add"
      >
        <menu-icon icon="add" />
      </button>
      <button
        ref="grip"
        type="button"
        tabindex="-1"
        class="rn-md-handle__button rn-md-handle__grip"
        :class="{ 'rn-md-handle__button--open': isMenuOpen }"
        aria-label="Block options"
        aria-haspopup="dialog"
        :aria-expanded="isMenuOpen ? 'true' : 'false'"
        title="Drag to move, click for options"
        @pointerdown="press"
        @click="openMenu"
      >
        <menu-icon icon="drag_indicator" />
      </button>
    </div>
    <div
      v-if="drop"
      class="rn-md-drop-line rn-md-dropcursor ProseMirror-dropcursor-block"
      :style="drop"
      data-testid="drop-line"
    />
  </div>
</template>

<script>
import { MenuIcon, formatShortcut } from '../../core/ui';
import { addLine, selectForMenu } from './commands';
import { firstLine, handleLeft, pathAt } from './dom';
import { trackDrag } from './drag';
import { blocksKey } from './extension';

/** Of both buttons, and the space between them and the text. */
const WIDTH = 36;
const GAP = 2;
/** As in style.css. */
const HEIGHT = 24;

export default {
  name: 'BlockHandle',
  components: { MenuIcon },
  variants: ['default'],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    /** Of the block the handle is at, or null when it is not shown. */
    pos: null,
    left: 0,
    top: 0,
    width: WIDTH,
    isMenuOpen: false,
    isDragging: false,
    /** The style of the line where a dragged block would land. */
    drop: null,
  }),

  computed: {
    altKey: () => formatShortcut('Alt'),
    isNarrow() {
      return this.width < WIDTH;
    },
  },

  mounted() {
    if (this.context.isTouch) return;
    const { root } = this.context;
    const { view } = this.editor;
    const surface = view.dom.parentElement;
    this.editor.on('transaction', this.onTransaction);
    const listen = (target, name, handler, options) => {
      target.addEventListener(name, handler, options);
      return () => target.removeEventListener(name, handler, options);
    };
    this.listeners = [
      listen(root, 'mousemove', this.follow),
      listen(root, 'mouseleave', this.hide),
      listen(root, 'keydown', this.hide, true),
      listen(surface, 'scroll', this.hide, { passive: true }),
    ];
  },

  beforeDestroy() {
    if (this.cancelDrag) this.cancelDrag();
    if (this.listeners) this.listeners.forEach(stop => stop());
    this.editor.off('transaction', this.onTransaction);
  },

  methods: {
    follow(event) {
      if (this.isMenuOpen || this.isDragging || this.$el.contains(event.target)) return;
      const { view } = this.editor;
      // While a button is held, text is being selected.
      const path = event.buttons ? [] : pathAt(view, event.clientY);
      if (!path.length) {
        this.hide();
        return;
      }
      const block = path[path.length - 1];
      const line = firstLine(view, block);
      const box = this.$el.getBoundingClientRect();
      this.startLeft = handleLeft(view, [block]);
      this.pos = block.pos;
      const room = parseFloat(window.getComputedStyle(view.dom).paddingLeft);
      const gap = room < WIDTH + GAP ? 0 : GAP;
      this.width = Math.min(WIDTH, room - gap);
      this.left = Math.max(0, Math.round(handleLeft(view, path) - box.left - this.width - gap));
      this.top = Math.round((line.top + line.bottom) / 2 - box.top - HEIGHT / 2);
    },

    hide() {
      if (!this.isMenuOpen && !this.isDragging) this.pos = null;
    },

    onTransaction({ transaction }) {
      const { isMenuOpen } = blocksKey.getState(this.editor.state);
      const isClosing = this.isMenuOpen && !isMenuOpen;
      this.isMenuOpen = isMenuOpen;
      // The blocks have moved. The next move of the pointer finds them again.
      if (isClosing || transaction.docChanged) this.hide();
    },

    add(event) {
      const { view } = this.editor;
      if (!addLine(this.pos, { above: event.altKey })(view.state, view.dispatch)) return;
      view.focus();
      this.editor.emit('openBlocks');
    },

    press(event) {
      this.wasDragged = false;
      if (event.button !== 0 || this.isMenuOpen) return;
      const { view } = this.editor;
      this.cancelDrag = trackDrag(view, event, {
        startLeft: this.startLeft,
        select: () => selectForMenu(this.pos)(view.state, view.dispatch),
        onStart: () => {
          this.isDragging = true;
          this.wasDragged = true;
        },
        onPlace: (place) => { this.drop = place && this.dropStyle(place); },
        onEnd: () => {
          this.isDragging = false;
          this.drop = null;
          this.hide();
        },
      });
    },

    dropStyle({ left, y }) {
      const box = this.$el.getBoundingClientRect();
      const text = this.editor.view.dom.getBoundingClientRect();
      const { paddingRight } = window.getComputedStyle(this.editor.view.dom);
      return {
        left: `${left - box.left}px`,
        top: `${y - box.top - 1}px`,
        width: `${text.right - parseFloat(paddingRight) - left}px`,
      };
    },

    openMenu() {
      if (this.wasDragged) {
        this.wasDragged = false;
        return;
      }
      this.editor.emit('openBlockMenu', { pos: this.pos, anchor: this.$refs.grip });
    },
  },
};
</script>
