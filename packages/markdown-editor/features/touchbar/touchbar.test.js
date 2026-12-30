/* eslint-env jest */
/**
 * What the bar offers, and how it reads the keyboard off the viewport. How it
 * behaves on a page is in touchbar.touch.spec.js.
 */
import {
  BulletList, ListItem, TaskItem, TaskList,
} from '@tiptap/extension-list';
import { CodeBlock } from '@tiptap/extension-code-block';
import { NodeSelection } from '@tiptap/pm/state';
import Vue from 'vue';
import { openEditor, select } from '../../testing';
import { blockChoices, buttonGroups } from './buttons';
import touchbar from './index';
import { readViewport, watchViewport } from './viewport';

const kind = (id, title, node, command) => ({
  id, title, icon: id, order: 20, turnInto: true, matches: ({ type }) => type.name === node, command,
});

/** Stands in for the features that add lists and code. */
const lists = {
  name: 'fakeLists',
  extensions: () => [BulletList, ListItem, TaskList, TaskItem.configure({ nested: true }), CodeBlock],
  nodes: {
    bulletList: (state, node) => state.renderContent(node),
    taskList: (state, node) => state.renderContent(node),
    listItem: (state, node) => state.wrapBlock('  ', '- ', node, () => state.renderContent(node)),
    taskItem: (state, node) => state.wrapBlock('  ', `- [${node.attrs.checked ? 'x' : ' '}] `, node, () => state.renderContent(node)),
    codeBlock: (state, node) => { state.text(node.textContent, false); state.closeBlock(node); },
  },
  blocks: [
    kind('todo', 'To-do list', 'taskItem', chain => chain.wrapInList('taskList')),
    kind('bulletList', 'Bulleted list', 'listItem', chain => chain.wrapInList('bulletList')),
    kind('code', 'Code', 'codeBlock', chain => chain.setNode('codeBlock')),
  ],
};

let opened = null;

function open(value, features = []) {
  const context = { isTouch: true };
  opened = openEditor(value, [touchbar, ...features], { context });
  const { editor } = opened;
  const groups = (options = {}) => buttonGroups(editor, context.blocks, {
    choosing: false, toggleChoosing: () => {}, ...options,
  });
  const ids = () => groups().map(group => group.map(({ id }) => id));
  const button = id => [].concat(...groups()).find(each => each.id === id);
  return {
    ...opened,
    groups,
    ids,
    button,
    choice: id => blockChoices(editor, context.blocks).find(each => each.id === id),
    press: id => button(id).run(),
  };
}

afterEach(() => {
  if (opened) opened.destroy();
  opened = null;
});

describe('the buttons', () => {
  it('leaves out what nothing answers, and adds it once something does', () => {
    const { editor, ids, press } = open('Words');
    expect(ids()).toEqual([
      ['turnInto'], ['bold', 'italic', 'strike', 'code'], ['highlight', 'underline'], ['undo', 'redo'],
    ]);
    const heard = [];
    ['openBlocks', 'openLink', 'openImage'].forEach(name => editor.on(name, () => heard.push(name)));
    expect(ids()).toEqual([
      ['add', 'turnInto'], ['bold', 'italic', 'strike', 'code', 'link'], ['highlight', 'underline'],
      ['image'], ['undo', 'redo'],
    ]);
    ['add', 'link', 'image'].forEach(press);
    expect(heard).toEqual(['openBlocks', 'openLink', 'openImage']);
  });

  it('puts formatting first when text is selected', () => {
    const { editor, ids } = open('Some words');
    select(editor, 'words');
    expect(ids()[0]).toEqual(['bold', 'italic', 'strike', 'code']);
    expect(ids()[1]).toEqual(['turnInto']);
    select(editor, 'words', { cursor: true });
    expect(ids()[0]).toEqual(['turnInto']);
  });

  it('formats the selection, says so, and undoes it', () => {
    const {
      editor, button, press, changes,
    } = open('Some words');
    expect(button('undo').disabled).toBe(true);
    select(editor, 'words');
    expect(button('bold').pressed).toBe(false);
    press('bold');
    expect(button('bold').pressed).toBe(true);
    expect(changes).toEqual(['Some **words**']);
    press('undo');
    expect(button('bold').pressed).toBe(false);
    expect(button('redo').disabled).toBe(false);
    press('redo');
    expect(editor.markdown.get()).toBe('Some **words**');
  });

  it('shows the kind of the current block, and says it in words', () => {
    const { editor, button, choice } = open('# Title\n\nWords\n\n> Quoted');
    select(editor, 'Title', { cursor: true });
    expect(button('turnInto')).toMatchObject({ glyph: 'H1', title: 'Turn into, now Heading 1' });
    expect(choice('heading1').pressed).toBe(true);
    select(editor, 'Quoted', { cursor: true });
    expect(button('turnInto').icon).toBe('format_quote');
    choice('text').run();
    expect(editor.markdown.get()).toBe('# Title\n\nWords\n\nQuoted');
  });

  it('keeps what an unchanged block holds', () => {
    const { editor, choice, changes } = open('', [lists]);
    editor.commands.setContent({
      type: 'doc',
      content: [{
        type: 'taskList',
        content: [{
          type: 'taskItem',
          attrs: { checked: true },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done' }] }],
        }],
      }],
    });
    changes.length = 0;
    select(editor, 'Done', { cursor: true });
    expect(choice('todo').pressed).toBe(true);
    choice('todo').run();
    expect(changes).toEqual([]);
    expect(editor.state.doc.firstChild.firstChild.attrs.checked).toBe(true);
  });

  it('has list buttons only with lists, on and off, and moves items in and out', () => {
    const {
      editor, ids, button, press,
    } = open('One\n\nTwo', [lists]);
    expect(ids()).toContainEqual(['todo', 'bulletList']);
    editor.commands.selectAll();
    press('bulletList');
    select(editor, 'One', { cursor: true });
    expect(button('bulletList').pressed).toBe(true);
    expect(button('indent').disabled).toBe(true);
    select(editor, 'Two', { cursor: true });
    expect(button('indent').disabled).toBe(false);
    press('indent');
    expect(editor.state.doc.firstChild.childCount).toBe(1);
    press('outdent');
    expect(editor.state.doc.firstChild.childCount).toBe(2);
    press('bulletList');
    expect(editor.state.doc.lastChild.type.name).toBe('paragraph');
    expect(button('indent')).toBeUndefined();
  });

  it('offers nothing that code cannot hold, but a way out of it', () => {
    const { editor, button, choice } = open('let x', [lists]);
    ['openBlocks', 'openLink', 'openImage'].forEach(name => editor.on(name, () => {}));
    editor.commands.setNode('codeBlock');
    ['add', 'bold', 'link', 'image'].forEach(id => expect(button(id).disabled).toBe(true));
    expect(button('turnInto').disabled).toBe(false);
    choice('text').run();
    expect(editor.state.doc.firstChild.type.name).toBe('paragraph');
    expect(button('bold').disabled).toBe(false);
  });

  it('has nothing to turn or format when only a line is selected', () => {
    const { editor, button, ids } = open('Words\n\n---\n\nMore');
    editor.on('openBlocks', () => {});
    editor.view.dispatch(editor.state.tr
      .setSelection(NodeSelection.create(editor.state.doc, editor.state.doc.firstChild.nodeSize)));
    expect(ids()[0]).toEqual(['add', 'turnInto']);
    expect(button('turnInto').disabled).toBe(true);
    expect(button('bold').disabled).toBe(true);
    expect(button('add').disabled).toBe(false);
  });

  it('works in an empty document', () => {
    const { editor, button, choice } = open('');
    expect(button('turnInto')).toMatchObject({ icon: 'notes', disabled: false });
    choice('heading2').run();
    expect(editor.state.doc.firstChild.attrs.level).toBe(2);
  });
});

describe('without a touch screen', () => {
  it('adds nothing to the editor', () => {
    opened = openEditor('Words', [touchbar], { context: { isTouch: false } });
    expect(opened.editor.storage.touchbar).toBeUndefined();
    const [Bar] = touchbar.ui;
    const h = component => component;
    expect(Bar.render(h, { props: { context: { isTouch: false } } })).toBe(null);
    expect(Bar.render(h, { props: { context: { isTouch: true } } }).name).toBe('TouchBar');
  });
});

describe('closing', () => {
  it('leaves nothing on the page when the editor is gone before the bar', () => {
    open('Words');
    const { editor } = opened;
    const [Bar] = touchbar.ui;
    const vm = new Vue({
      render: h => h(Bar, { props: { editor, context: { isTouch: true, blocks: [] } } }),
    }).$mount();
    const [bar] = vm.$children;
    editor.view.dom.focus();
    bar.show();
    bar.publish(48);
    const { style } = document.documentElement;
    expect(style.getPropertyValue('--rn-md-touchbar-height')).toBe('48px');
    const left = jest.spyOn(bar, 'unwatchViewport');

    // The order an app closes them in: the component around both destroys the
    // editor first, and Vue takes the bar away after that.
    editor.destroy();
    const failed = jest.spyOn(console, 'error').mockImplementation(() => {});
    vm.$destroy();
    expect(failed).not.toHaveBeenCalled();
    failed.mockRestore();
    expect(style.getPropertyValue('--rn-md-touchbar-height')).toBe('');
    expect(left).toHaveBeenCalled();
    opened = null;
  });
});

describe('the viewport', () => {
  /** A window of `width` by `height`; each test has its own width. */
  function fakeWindow(width, height, hasViewport = true) {
    const win = new EventTarget();
    const size = () => ({ clientWidth: win.innerWidth, clientHeight: win.innerHeight });
    Object.assign(win, { innerWidth: width, innerHeight: height });
    Object.defineProperty(win, 'document', { get: () => ({ documentElement: size() }) });
    if (hasViewport) {
      win.visualViewport = Object.assign(new EventTarget(), {
        offsetTop: 0, offsetLeft: 0, width, height, scale: 1,
      });
    }
    return win;
  }
  const change = (win, viewport, name = 'resize') => {
    Object.assign(win.visualViewport, viewport);
    win.visualViewport.dispatchEvent(new Event(name));
  };

  it('ends where the keyboard begins', () => {
    const win = fakeWindow(390, 800);
    const seen = [];
    const stop = watchViewport(now => seen.push(now), win);
    change(win, { height: 460 });
    expect(seen[0]).toMatchObject({
      top: 0, bottom: 460, hidden: 340, keyboard: true,
    });
    // iOS slides the visible part down over the page: just as much is hidden.
    change(win, { offsetTop: 340 }, 'scroll');
    expect(seen[1]).toMatchObject({
      top: 340, bottom: 800, hidden: 340, keyboard: true,
    });
    change(win, { offsetTop: 0, height: 800 });
    expect(seen[2]).toMatchObject({ bottom: 800, hidden: 0, keyboard: false });
    stop();
    change(win, { height: 460 });
    expect(seen).toHaveLength(3);
  });

  it('knows a keyboard that shrinks the whole window', () => {
    const win = fakeWindow(412, 840);
    readViewport(win);
    win.innerHeight = 500;
    win.visualViewport.height = 500;
    expect(readViewport(win)).toMatchObject({ bottom: 500, hidden: 340, keyboard: true });
  });

  it('does not take turning the phone for a keyboard', () => {
    const win = fakeWindow(391, 801);
    readViewport(win);
    Object.assign(win, { innerWidth: 801, innerHeight: 391 });
    Object.assign(win.visualViewport, { width: 801, height: 391 });
    expect(readViewport(win)).toMatchObject({ bottom: 391, hidden: 0, keyboard: false });
  });

  it('does not take zooming in, or an address bar, for a keyboard', () => {
    const win = fakeWindow(392, 802);
    readViewport(win);
    Object.assign(win.visualViewport, { width: 196, height: 401, scale: 2 });
    expect(readViewport(win).keyboard).toBe(false);
    Object.assign(win.visualViewport, { width: 392, height: 720, scale: 1 });
    expect(readViewport(win).keyboard).toBe(false);
  });

  it('makes do with the window in an old web view', () => {
    const win = fakeWindow(360, 640, false);
    const seen = [];
    watchViewport(now => seen.push(now), win);
    win.innerHeight = 300;
    win.dispatchEvent(new Event('resize'));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ bottom: 300, width: 360, keyboard: true });
  });
});
