/* eslint-env jest */
/**
 * MarkdownEditor, seen from its hosts: markdown in through `value`, markdown
 * out through `input`. A break here is silent data loss in every form that
 * uses it, so the real editor is mounted, not a stub.
 */
import Vue from 'vue';
import MarkdownEditor from './MarkdownEditor.vue';
import allFeatures from './features';

Vue.config.productionTip = false;
Vue.config.devtools = false;

function mount(props = {}) {
  const inputs = [];
  const host = new Vue({
    data: () => ({ props: { value: '', features: [], ...props } }),
    render(h) {
      return h(MarkdownEditor, {
        ref: 'editor', props: this.props, on: { input: text => inputs.push(text) },
      });
    },
  }).$mount();
  document.body.appendChild(host.$el);
  const component = host.$refs.editor;
  return {
    host,
    component,
    inputs,
    set: (next) => {
      host.props = { ...host.props, ...next };
      return Vue.nextTick();
    },
    tiptap: () => component.getEditorInstance(),
  };
}

describe('MarkdownEditor', () => {
  it('opens with the value it was given, and says nothing', async () => {
    const { tiptap, inputs } = mount({ value: 'Closes the **last** blocker.' });
    await Vue.nextTick();
    expect(tiptap().getText()).toBe('Closes the last blocker.');
    tiptap().commands.focus('end');
    expect(inputs).toEqual([]);
  });

  it('emits what was typed, so a parent can own the draft', () => {
    const { tiptap, inputs } = mount({ value: 'First' });
    tiptap().chain().focus('end').splitBlock().insertContent('Second')
      .run();
    expect(inputs[inputs.length - 1]).toBe('First\n\nSecond');
  });

  it('shows a value changed from outside, without emitting it back', async () => {
    const { tiptap, inputs, set } = mount({ value: 'first' });
    await set({ value: 'second' });
    expect(tiptap().getText()).toBe('second');
    expect(inputs).toEqual([]);
  });

  it('keeps the cursor when the host echoes a change back', async () => {
    const { tiptap, inputs, set } = mount({ value: 'one' });
    tiptap().chain().focus('start').insertContent('x').run();
    await set({ value: inputs[0] });
    expect(tiptap().state.selection.from).toBe(2);
  });

  it('starts over when editorKey changes, so undo cannot cross items', async () => {
    const { tiptap, set } = mount({ value: 'item one', editorKey: 1 });
    const before = tiptap();
    before.commands.insertContent('edited ');
    await set({ value: 'item two', editorKey: 2 });
    await Vue.nextTick();
    expect(before.isDestroyed).toBe(true);
    expect(tiptap().getText()).toBe('item two');
    expect(tiptap().can().undo()).toBe(false);
  });

  it('applies the variant and its overrides', () => {
    const { component } = mount({
      variant: 'compact', configs: { minHeight: '80px', placeholder: 'Describe it' }, wrapperClass: 'mine',
    });
    expect(component.$el.className).toBe('markdown-editor markdown-editor--compact mine');
    const surface = component.$el.querySelector('.markdown-editor__surface');
    expect(surface.style.minHeight).toBe('80px');
    expect(surface.style.maxHeight).toBe('120px');
    expect(surface.querySelector('.is-empty').getAttribute('data-placeholder')).toBe('Describe it');
  });

  it('leaves nothing behind when it is destroyed', () => {
    const { host, tiptap, component } = mount({ value: 'x' });
    const editor = tiptap();
    host.$destroy();
    expect(editor.isDestroyed).toBe(true);
    expect(component.getEditorInstance()).toBe(null);
  });

  it('takes every feature along, when it goes and when it starts over', async () => {
    const thrown = jest.fn();
    Vue.config.errorHandler = thrown;
    const { host, set } = mount({ value: 'x', features: allFeatures });
    await Vue.nextTick();
    await set({ editorKey: 1 });
    await Vue.nextTick();
    host.$destroy();
    Vue.config.errorHandler = undefined;
    expect(thrown.mock.calls.map(([error]) => error.message)).toEqual([]);
    expect(document.querySelector('.rn-md-panel')).toBe(null);
  });
});
