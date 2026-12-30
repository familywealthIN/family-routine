import MarkdownField from '@routine-notes/ui/molecules/MarkdownField/MarkdownField.vue';
import Vue from 'vue';
import features from 'virtual:features';
import viewFeatures from 'virtual:view';
import LazyMarkdownEditor from '../LazyMarkdownEditor';
import MarkdownEditor from '../MarkdownEditor.vue';
import MarkdownView from '../MarkdownView.vue';
import './harness.css';

Vue.config.productionTip = false;
Vue.config.devtools = false;

const query = new URLSearchParams(window.location.search);
const host = query.get('host') || 'page';

/**
 * What the tests read and drive. `closed` counts how often the host would have
 * closed: a popup that swallows its own Escape and clicks leaves it at 0.
 */
const harness = {
  editor: null, changes: [], closed: 0, errors: [],
};
window.harness = harness;
window.addEventListener('error', event => harness.errors.push(event.message));
Vue.config.errorHandler = (error) => {
  harness.errors.push(error.message);
  console.error(error);
};

const app = new Vue({
  data: { value: query.get('value') || '' },
  render(h) {
    if (host === 'field') {
      return h('div', { class: 'sheet' }, [h('div', { class: 'sheet__panel sheet__panel--app' }, [h(MarkdownField, {
        ref: 'editor',
        props: { value: this.value },
        on: { input: markdown => harness.changes.push(markdown) },
      })])]);
    }
    const editor = h('div', { class: 'field' }, [h(query.get('lazy') ? LazyMarkdownEditor : MarkdownEditor, {
      ref: 'editor',
      props: {
        value: this.value,
        features,
        variant: query.get('variant') || 'default',
        configs: query.get('placeholder') ? { placeholder: query.get('placeholder') } : {},
      },
      on: {
        input: (markdown) => {
          harness.changes.push(markdown);
          this.value = markdown;
        },
        ready: (tiptap) => {
          harness.editor = tiptap;
          // Room for the block handle, so that lines of both are as wide.
          const { paddingLeft } = getComputedStyle(tiptap.view.dom);
          document.documentElement.style.setProperty('--gutter', paddingLeft);
        },
      },
    })]);
    const view = query.get('view') && h('div', { class: 'field field--view' }, [h(MarkdownView, {
      props: { source: this.value, features: viewFeatures, interactive: true },
      on: { input: (markdown) => { this.value = markdown; } },
    })]);
    const content = [h('button', { attrs: { id: 'before' } }, 'before'), editor, view];

    if (host === 'sheet') {
      // As packages/ui ResponsiveSheet: clipped, transformed, z-index 70.
      return h('div', { class: 'sheet' }, [h('div', { class: 'sheet__panel', attrs: { role: 'dialog' } }, content)]);
    }
    if (host === 'dialog') {
      // As Vuetify 1.5 v-dialog: traps focus, and an outside click closes it.
      return h('div', { class: 'v-dialog__content' }, [h('div', { class: 'v-dialog', ref: 'dialog' }, content)]);
    }
    return h('div', { class: 'page' }, content);
  },
  mounted() {
    if (host === 'page' || host === 'field') return;
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) harness.closed += 1;
    });
    if (host !== 'dialog') return;
    const inside = target => this.$el.contains(target);
    document.addEventListener('click', (event) => {
      if (!inside(event.target)) harness.closed += 1;
    });
    document.addEventListener('focusin', (event) => {
      if (!inside(event.target)) this.$el.querySelector('#before').focus();
    });
  },
}).$mount('#app');

harness.setValue = (value) => { app.value = value; };
harness.component = app.$refs.editor;
Object.defineProperty(harness, 'markdown', { get: () => harness.editor.markdown.get() });
