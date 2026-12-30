<!--
  Markdown, read only. Shares its syntax and its stylesheet with the editor
  but none of its weight: no Tiptap, no ProseMirror.
-->
<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div
    class="rn-markdown rn-markdown--view"
    v-html="html"
  />
</template>

<script>
import viewFeatures from './features/view';
import { composeDialect } from './core/registry';
import { createViewDialect } from './core/markdown/dialect';
import './styles/markdown-content.css';

// One renderer per set of features: building one is the slow part.
const renderers = new Map();

function rendererFor(features) {
  if (!renderers.has(features)) {
    const dialect = composeDialect(features);
    renderers.set(features, { md: createViewDialect(dialect), mounts: dialect.mounts });
  }
  return renderers.get(features);
}

export default {
  name: 'MarkdownView',

  props: {
    source: { type: String, default: '' },
    /**
     * Lets the reader tick a to-do. `input` then carries the markdown with
     * that one box changed.
     */
    interactive: { type: Boolean, default: false },
    /** For tests and the harness: render with only these features. */
    features: { type: Array, default: () => viewFeatures },
  },

  computed: {
    html() {
      const { md } = rendererFor(this.features);
      return md.render(String(this.source || '').replace(/\r\n?/g, '\n'), {
        interactive: this.interactive,
      });
    },
  },

  watch: {
    html() {
      this.$nextTick(this.hydrate);
    },
  },

  mounted() {
    this.hydrate();
  },

  beforeDestroy() {
    this.dehydrate();
  },

  methods: {
    /** Gives each feature the rendered DOM to add behaviour to. */
    hydrate() {
      this.dehydrate();
      if (this._isDestroyed) return;
      const view = this;
      this.cleanups = rendererFor(this.features).mounts
        .map(mount => mount(this.$el, {
          // Always the current one: it can change without changing the HTML.
          get source() { return view.source; },
          interactive: this.interactive,
          change: markdown => this.$emit('input', markdown),
        }))
        .filter(Boolean);
    },

    dehydrate() {
      (this.cleanups || []).forEach(cleanup => cleanup());
      this.cleanups = [];
    },
  },
};
</script>
