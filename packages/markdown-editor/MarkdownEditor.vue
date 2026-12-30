<!--
  A block editor whose value is markdown.

  `input` fires with the new markdown whenever an edit changes it, never on
  open: opening and closing a note leaves it exactly as it was written.
-->
<template>
  <div
    class="markdown-editor"
    :class="[`markdown-editor--${variant}`, wrapperClass]"
    @mousedown="onBackgroundPress"
  >
    <div
      ref="surface"
      class="markdown-editor__surface"
      :style="surfaceStyle"
    />
    <template v-if="mountId">
      <component
        :is="part"
        v-for="(part, i) in parts"
        :key="`${mountId}-${i}`"
        :editor="editor"
        :context="context"
      />
    </template>
  </div>
</template>

<script>
import './core/oldBrowsers';
import defaultConfig from './configs/default';
import compactConfig from './configs/compact';
import allFeatures from './features';
import { createEditor } from './core/createEditor';
import { isTouchDevice } from './core/ui';
import './styles/markdown-content.css';
import './styles/editor.css';

const CONFIGS = { default: defaultConfig, compact: compactConfig };

export default {
  name: 'MarkdownEditor',

  props: {
    value: { type: String, default: '' },
    /**
     *   "default" - block handles, grows with its text (goal descriptions).
     *   "compact" - no handles, capped height (inline editors in a form).
     */
    variant: {
      type: String,
      default: 'default',
      validator: variant => !!CONFIGS[variant],
    },
    /**
     * Overrides for the variant: `placeholder`, `minHeight`, `maxHeight`, and
     * `uploadImage(file)`, which stores a picture and resolves to its URL.
     * Without it, pictures are added by URL only.
     */
    configs: { type: Object, default: () => ({}) },
    /** Change it to start over with the current `value`, undo history included. */
    editorKey: { type: [String, Number], default: 0 },
    wrapperClass: { type: [String, Array, Object], default: undefined },
    /** For tests and the harness: run with only these features. */
    features: { type: Array, default: () => allFeatures },
    /** Starts with the cursor in the text; see `focus` for where. */
    autofocus: { type: [Boolean, String, Object], default: false },
    /** Accessible name of the text area. */
    label: { type: String, default: 'Description' },
  },

  data: () => ({
    /** Identifies the running editor; 0 while there is none. */
    mountId: 0,
  }),

  computed: {
    settings() {
      return { ...CONFIGS[this.variant], ...this.configs };
    },
    surfaceStyle() {
      const { minHeight, maxHeight } = this.settings;
      return { minHeight: minHeight || null, maxHeight: maxHeight || null };
    },
  },

  watch: {
    value(next) {
      const editor = this.getEditorInstance();
      if (editor) editor.markdown.set(next);
    },
    editorKey: 'restart',
    variant: 'restart',
    'settings.placeholder'(placeholder) {
      this.context.placeholder = placeholder;
    },
  },

  // `editor`, `context` and `parts` stay out of `data`: Vue would walk into
  // the whole document to observe it.
  mounted() {
    this.start();
    if (this.autofocus) this.focus(this.autofocus === true ? 'end' : this.autofocus);
  },

  beforeDestroy() {
    this.stop();
  },

  methods: {
    start() {
      this.context = {
        root: this.$el,
        isTouch: isTouchDevice(),
        uploadImage: file => this.settings.uploadImage(file),
        canUploadImage: () => typeof this.settings.uploadImage === 'function',
      };
      this.editor = createEditor({
        value: this.value,
        features: this.features,
        variant: this.variant,
        placeholder: this.settings.placeholder,
        context: this.context,
        attributes: { 'aria-label': this.label },
        onChange: markdown => this.$emit('input', markdown),
        onFocus: ({ event }) => this.$emit('focus', event),
        onBlur: ({ event }) => this.$emit('blur', event),
      });
      this.editor.contentComponent = this;
      this.editor.mount(this.$refs.surface);
      this.settle();
      this.parts = this.editor.features.ui
        .filter(part => !part.variants || part.variants.includes(this.variant));
      this.mountId = this.lastMountId = (this.lastMountId || 0) + 1;
      this.$emit('ready', this.editor);
    },

    /**
     * Plugins such as the one keeping an empty line at the end act only on a
     * transaction. Without this the first one would be the focus event, which
     * Safari and iOS send in the middle of `commands.focus()`: the document
     * then changes under that command and it throws.
     */
    settle() {
      const { state, view } = this.editor;
      view.dispatch(state.tr.setMeta('rnSetValue', true).setMeta('addToHistory', false));
    },

    stop() {
      this.mountId = 0;
      if (!this.editor) return;
      this.editor.destroy();
      this.editor.contentComponent = null;
    },

    restart() {
      this.stop();
      // Let the old popups go before new ones are made for the new editor.
      this.$nextTick(() => {
        if (!this._isDestroyed) this.start();
      });
    },

    /** Pressing the empty space below the text continues at its end. */
    onBackgroundPress(event) {
      if (event.target !== this.$refs.surface && event.target !== this.$el) return;
      event.preventDefault();
      this.focus('end');
    },

    /**
     * 'start', 'end', a document position, or the point `{ x, y }` measured
     * from the text's top left corner.
     */
    focus(where = 'end') {
      if (!this.editor || this.editor.isDestroyed) return;
      this.editor.commands.focus(
        where && typeof where === 'object' ? this.positionAt(where) : where,
      );
    },

    positionAt({ x, y }) {
      const { view } = this.editor;
      const box = view.dom.getBoundingClientRect();
      const { paddingLeft, paddingTop } = window.getComputedStyle(view.dom);
      const found = view.posAtCoords({
        left: box.left + parseFloat(paddingLeft) + x,
        top: box.top + parseFloat(paddingTop) + y,
      });
      return found ? found.pos : 'end';
    },

    /** The Tiptap editor, for callers that need more than text in and out. */
    getEditorInstance() {
      return this.editor && !this.editor.isDestroyed ? this.editor : null;
    },
  },
};
</script>
