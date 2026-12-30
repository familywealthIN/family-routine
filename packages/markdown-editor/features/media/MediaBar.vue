<!-- The bar over a selected image or embed. -->
<template>
  <floating-panel
    ref="bar"
    :open="shown"
    :anchor="anchor"
    :editor="editor"
    placement="top"
    :distance="8"
    kind="bar"
    role="toolbar"
    :label="isImage ? 'Image' : 'Embed'"
    testid="media-bar"
    @close="onClose"
  >
    <template v-if="shown">
      <template v-if="isImage">
        <button
          type="button"
          class="rn-md-button"
          aria-label="Change address"
          title="Change address"
          @click="edit('changeImage')"
        >
          <menu-icon icon="link" />
        </button>
        <button
          type="button"
          class="rn-md-button rn-md-media-bar__alt"
          :aria-label="media.alt ? 'Edit alt text' : 'Add alt text'"
          title="Describe the picture"
          @click="edit('describeImage')"
        >Alt</button>
        <template v-if="!broken">
          <span class="rn-md-divider" />
          <button
            v-for="size in sizes"
            :key="size.id"
            type="button"
            class="rn-md-button"
            :aria-label="size.title"
            :title="size.title"
            :aria-pressed="sizeId === size.id ? 'true' : 'false'"
            @click="resize(size)"
          >
            <menu-icon :icon="size.icon" />
          </button>
        </template>
        <span class="rn-md-divider" />
        <button
          type="button"
          class="rn-md-button"
          :aria-label="copied ? 'Copied' : 'Copy address'"
          title="Copy address"
          @click="copy"
        >
          <menu-icon :icon="copied ? 'check' : 'content_copy'" />
        </button>
      </template>
      <template v-else>
        <button
          type="button"
          class="rn-md-button"
          aria-label="Open in a new tab"
          title="Open in a new tab"
          @click="open"
        >
          <menu-icon icon="open_in_new" />
        </button>
        <button
          type="button"
          class="rn-md-button"
          aria-label="Change address"
          title="Change address"
          @click="edit('changeEmbed')"
        >
          <menu-icon icon="link" />
        </button>
      </template>
      <button
        type="button"
        class="rn-md-button"
        aria-label="Delete"
        title="Delete"
        @click="remove"
      >
        <menu-icon icon="delete_outline" />
      </button>
    </template>
  </floating-panel>
</template>

<script>
import { FloatingPanel, MenuIcon, followEditor } from '../../core/ui';
import { changeSelected, removeSelected, selectedMedia } from './actions';
import barKeys from './barKeys';
import { copyText } from './copyText';
import { fillsText, textWidth } from './imageView';
import { nodeAnchor } from './place';
import { pageAddress } from './shareLinks';

/** As parts of the width of the text. */
const SIZES = [
  {
    id: 'small', title: 'Small', icon: 'photo_size_select_small', part: 1 / 3,
  },
  {
    id: 'half', title: 'Half width', icon: 'photo_size_select_large', part: 1 / 2,
  },
  {
    id: 'full', title: 'Full width', icon: 'photo_size_select_actual', part: 1,
  },
];

export default {
  name: 'MediaBar',
  components: { FloatingPanel, MenuIcon },
  mixins: [followEditor, barKeys],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    /** What the bar is for, `{ kind, pos, src, alt }`; null while hidden. */
    media: null,
    sizeId: '',
    broken: false,
    copied: false,
  }),

  computed: {
    shown() {
      return !!this.media;
    },
    isImage() {
      return this.shown && this.media.kind === 'image';
    },
    sizes: () => SIZES,
  },

  watch: {
    editorTick: 'follow',
    /** Keeps the outline while the focus is in the bar. */
    shown(shown) {
      if (!this.editor.isDestroyed) this.editor.view.dom.classList.toggle('rn-md-with-media-bar', shown);
    },
  },

  mounted() {
    const { dom } = this.editor.view;
    // The picture's own listeners go first: they mark one that is broken.
    const measureLater = () => setTimeout(this.measure);
    this.listeners = [
      [dom, 'load', measureLater],
      [dom, 'error', measureLater],
      // Pressing it again asks for the bar that Escape took away.
      [dom, 'pointerdown', () => { this.dismissed = false; }],
      [dom, 'pointerup', this.follow],
      [document, 'focusout', this.checkFocus],
      [document, 'dragstart', () => { this.dragging = true; this.follow(); }],
      [document, 'dragend', () => { this.dragging = false; this.follow(); }],
    ];
    this.listeners.forEach(([target, name, run]) => target.addEventListener(name, run, true));
  },

  beforeDestroy() {
    clearTimeout(this.copiedTimer);
    this.listeners.forEach(([target, name, run]) => target.removeEventListener(name, run, true));
  },

  methods: {
    anchor() {
      return this.media && nodeAnchor(this.editor.view, this.media.pos);
    },

    /** Runs after every change in the editor, and when it gets or loses focus. */
    follow() {
      const { editor } = this;
      if (editor.isDestroyed) return;
      const { selection } = editor.state;
      if (!this.last || !this.last.eq(selection)) this.dismissed = false;
      this.last = selection;
      const found = selectedMedia(editor.state);
      const isWanted = found && editor.isEditable && !this.dismissed && !this.dragging
        && (editor.view.hasFocus() || this.barHasFocus());
      this.media = isWanted ? {
        kind: found.node.type.name, pos: found.pos, src: found.node.attrs.src, alt: found.node.attrs.alt,
      } : null;
      this.measure();
    },

    checkFocus() {
      // It may be on its way from the text into the bar, or back.
      if (this.shown) setTimeout(this.follow);
    },

    /** Which size the picture has, and whether there is a picture at all. */
    measure() {
      if (this.editor.isDestroyed || !this.isImage) return;
      const wrapper = this.editor.view.nodeDOM(this.media.pos);
      if (!wrapper) return;
      const most = textWidth(wrapper);
      const width = wrapper.querySelector('img').offsetWidth;
      const size = SIZES.find(({ part }) => Math.abs(most * part - width) < 2);
      this.sizeId = size ? size.id : '';
      this.broken = wrapper.classList.contains('rn-md-image--broken');
    },

    onClose(reason) {
      // Presses elsewhere move the selection or the focus, and `follow` sees that.
      if (reason !== 'escape') return;
      if (this.barHasFocus()) {
        this.editor.view.focus();
        return;
      }
      this.dismissed = true;
      this.follow();
    },

    resize({ part }) {
      const wrapper = this.editor.view.nodeDOM(this.media.pos);
      const most = Math.floor(textWidth(wrapper));
      const needsNoWidth = part === 1 && fillsText(wrapper.querySelector('img'));
      changeSelected(this.editor, { width: needsNoWidth ? null : Math.round(most * part) });
    },
    edit(card) {
      this.editor.emit('editMedia', { card });
    },
    copy() {
      copyText(this.media.src).then((done) => {
        this.copied = done;
        clearTimeout(this.copiedTimer);
        this.copiedTimer = setTimeout(() => { this.copied = false; }, 1500);
      });
    },
    open() {
      window.open(pageAddress(this.media.src), '_blank', 'noopener');
    },
    remove() {
      removeSelected(this.editor);
    },
  },
};
</script>
