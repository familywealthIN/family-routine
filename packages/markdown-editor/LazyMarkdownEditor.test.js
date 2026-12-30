/* eslint-env jest */
/**
 * The editor as hosts get it: loaded on first use. Whatever the network does,
 * the text stays visible and there is somewhere to write.
 */
let Vue;
let lazy;

const settle = () => new Promise(resolve => setTimeout(resolve, 20));

function load(editor) {
  jest.resetModules();
  jest.doMock('./MarkdownEditor.vue', editor);
  /* eslint-disable global-require */
  Vue = require('vue');
  Vue = Vue.default || Vue;
  lazy = require('./index');
  /* eslint-enable global-require */
  Vue.config.productionTip = false;
  Vue.config.devtools = false;
}

const focus = jest.fn();
const stub = () => ({
  __esModule: true,
  default: {
    name: 'StubEditor',
    props: ['value', 'variant', 'configs', 'label', 'autofocus'],
    methods: { focus, getEditorInstance: () => 'tiptap' },
    render(h) { return h('div', { class: 'stub' }, this.value); },
  },
});
const offline = () => { throw new Error('Loading chunk markdown-editor failed'); };

function mount(props = {}) {
  const events = [];
  const host = new Vue({
    data: () => ({ props: { value: 'Some **bold** text', ...props } }),
    render(h) {
      const { value, variant, configs, ...attrs } = this.props;
      return h(lazy.MarkdownEditor, {
        ref: 'editor',
        props: { value, variant, configs },
        attrs,
        on: {
          input: text => events.push(['input', text]),
          blur: () => events.push(['blur']),
        },
      });
    },
  }).$mount();
  document.body.appendChild(host.$el);
  return { host, events, component: host.$refs.editor };
}

beforeEach(() => focus.mockClear());
afterEach(() => { document.body.innerHTML = ''; });

describe('before the editor has loaded', () => {
  beforeEach(() => load(stub));

  it('shows the text as the editor will', () => {
    const { host } = mount();
    expect(host.$el.getAttribute('aria-busy')).toBe('true');
    expect(host.$el.querySelector('strong').textContent).toBe('bold');
  });

  it('keeps the size the host asked for', () => {
    const { host } = mount({ configs: { minHeight: '200px', maxHeight: '300px' } });
    const { style } = host.$el.querySelector('.markdown-editor__surface');
    expect([style.minHeight, style.maxHeight]).toEqual(['200px', '300px']);
  });

  it('has no Tiptap instance yet, and says so instead of failing', () => {
    expect(mount().component.getEditorInstance()).toBe(null);
  });

  it('focuses later when asked too early', async () => {
    const { component } = mount();
    component.focus('start');
    expect(focus).not.toHaveBeenCalled();
    await settle();
    expect(focus.mock.calls).toEqual([['start']]);
  });
});

describe('once it has loaded', () => {
  beforeEach(() => load(stub));

  it('hands over props, attributes, events and methods', async () => {
    const { host, events, component } = mount({ variant: 'compact', label: 'Notes', autofocus: 'end' });
    await settle();
    const [editor] = component.$children;
    expect(editor.$options.name).toBe('StubEditor');
    expect(editor.$props).toMatchObject({
      value: 'Some **bold** text', variant: 'compact', label: 'Notes', autofocus: 'end',
    });
    editor.$emit('input', 'new');
    expect(events).toEqual([['input', 'new']]);
    expect(component.getEditorInstance()).toBe('tiptap');
    expect(focus).not.toHaveBeenCalled();
    host.props = { ...host.props, value: 'changed' };
    await Vue.nextTick();
    expect(host.$el.textContent).toBe('changed');
  });

  it('is there at once for the next one', async () => {
    await lazy.loadMarkdownEditor();
    expect(mount().host.$el.className).toBe('stub');
  });
});

describe('when it cannot be loaded', () => {
  beforeEach(() => load(offline));

  it('offers a plain text box that saves the same way', async () => {
    const { host, events } = mount({ label: 'Notes' });
    await settle();
    const box = host.$el.querySelector('textarea');
    expect(box.value).toBe('Some **bold** text');
    expect(box.getAttribute('aria-label')).toBe('Notes');
    box.value = 'typed';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new Event('blur'));
    expect(events).toEqual([['input', 'typed'], ['blur']]);
  });

  it.each([
    ['a caret point', { x: 3, y: 4 }],
    ['the end', 'end'],
  ])('focuses the text box for autofocus at %s', async (name, autofocus) => {
    const { host } = mount({ autofocus });
    await settle();
    expect(document.activeElement).toBe(host.$el.querySelector('textarea'));
  });

  it('tries again for the next editor', async () => {
    mount();
    await settle();
    jest.doMock('./MarkdownEditor.vue', stub);
    const { host } = mount();
    await settle();
    expect(host.$el.className).toBe('stub');
  });
});
