/**
 * MarkdownEditor, loaded the first time something shows one. The editor is by
 * far the heaviest part of the app, and most visits never write a description.
 *
 * Same props, events and methods as MarkdownEditor.vue. Until it arrives, the
 * text shows as MarkdownView draws it, which is how the editor will show it
 * too. If it cannot be loaded (offline, say), a plain text box takes its
 * place, so there is always somewhere to write.
 */
import MarkdownView from './MarkdownView.vue';
import defaultConfig from './configs/default';
import compactConfig from './configs/compact';
import './styles/editor.css';

let Editor = null;
let loading = null;

/** Fetches the editor ahead of time. Safe to call often. */
export function loadMarkdownEditor() {
  if (!loading) {
    loading = import(/* webpackChunkName: "markdown-editor" */ './MarkdownEditor.vue')
      .then((module) => {
        Editor = module.default;
        return Editor;
      })
      .catch((error) => {
        // The next editor on screen tries again.
        loading = null;
        throw error;
      });
  }
  return loading;
}

export default {
  name: 'LazyMarkdownEditor',
  inheritAttrs: false,

  props: {
    value: { type: String, default: '' },
    variant: { type: String, default: 'default' },
    configs: { type: Object, default: () => ({}) },
  },

  data: () => ({ state: Editor ? 'ready' : 'loading' }),

  created() {
    if (this.state === 'ready') return;
    loadMarkdownEditor()
      .then(() => { this.state = 'ready'; })
      .catch(() => { this.state = 'failed'; })
      .then(() => this.$nextTick())
      .then(() => this.focusWaiting());
  },

  methods: {
    focus(where) {
      const { editor } = this.$refs;
      if (editor) editor.focus(where);
      else this.focusLater = where || 'end';
    },

    /** Gives the focus that was asked for while there was nothing to focus. */
    focusWaiting() {
      // The editor itself sees to `autofocus`; a plain text box cannot.
      const wanted = this.focusLater || (this.state === 'failed' && this.$attrs.autofocus);
      this.focusLater = null;
      if (wanted) this.focus(wanted);
    },

    getEditorInstance() {
      const { editor } = this.$refs;
      return editor && editor.getEditorInstance ? editor.getEditorInstance() : null;
    },
  },

  render(h) {
    const { value, variant, configs } = this;
    if (this.state === 'ready') {
      return h(Editor, {
        ref: 'editor',
        attrs: this.$attrs,
        props: { value, variant, configs },
        on: this.$listeners,
      });
    }

    const settings = {
      ...(variant === 'compact' ? compactConfig : defaultConfig),
      ...configs,
    };
    const style = { minHeight: settings.minHeight || null, maxHeight: settings.maxHeight || null };
    const root = {
      staticClass: 'markdown-editor',
      class: [`markdown-editor--${variant}`, this.$attrs.wrapperClass || this.$attrs['wrapper-class']],
    };

    if (this.state === 'failed') {
      return h('div', root, [
        h('textarea', {
          ref: 'editor',
          staticClass: 'markdown-editor__plain',
          style,
          attrs: { placeholder: settings.placeholder, 'aria-label': this.$attrs.label || 'Description' },
          domProps: { value },
          on: {
            input: event => this.$emit('input', event.target.value),
            focus: event => this.$emit('focus', event),
            blur: event => this.$emit('blur', event),
          },
        }),
      ]);
    }

    return h('div', { ...root, attrs: { 'aria-busy': 'true' } }, [
      h('div', { staticClass: 'markdown-editor__surface markdown-editor__surface--loading', style }, [
        h(MarkdownView, { props: { source: value } }),
      ]),
    ]);
  },
};
