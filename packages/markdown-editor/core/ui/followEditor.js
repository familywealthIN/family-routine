/**
 * Mixin for a component with an `editor` prop. The editor is not reactive, so
 * read its state through `this.state` in computeds and templates: it re-reads
 * after every transaction, and on focus and blur.
 */
export default {
  data: () => ({ editorTick: 0 }),

  computed: {
    state() {
      return this.editorTick >= 0 ? this.editor.state : null;
    },
    hasFocus() {
      return this.editorTick >= 0 && this.editor.isFocused;
    },
  },

  created() {
    this.onEditorTick = () => { this.editorTick += 1; };
    ['transaction', 'focus', 'blur'].forEach(name => this.editor.on(name, this.onEditorTick));
  },

  beforeDestroy() {
    ['transaction', 'focus', 'blur'].forEach(name => this.editor.off(name, this.onEditorTick));
  },
};
