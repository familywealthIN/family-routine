import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { BlockSelection } from './BlockSelection';
import { commonKind, turnBlocksInto } from './actions';
import { isShown } from './dom';
import { isItem } from './structure';
import {
  addLine, deleteBlocks, duplicateBlocks, editText, extendSelection, moveDown, moveUp, selectAll,
  selectBlock, selectBlocks, selectNext,
} from './commands';

/** `{ isMenuOpen }`: blocks stay tinted while the menu's field has the focus. */
export const blocksKey = new PluginKey('blocks');

const hasBlocks = state => state.selection instanceof BlockSelection;

/** Whether the block at `pos` shows: not when it is in a closed toggle. */
const isSeen = view => pos => isShown(view.nodeDOM(pos));

/** The keys that work in the text as well. */
const editingKeys = editor => ({
  'Mod-a': selectAll,
  'Mod-d': duplicateBlocks,
  'Mod-Shift-ArrowUp': moveUp,
  'Mod-Shift-ArrowDown': moveDown,
  'Mod-/': () => {
    editor.emit('openBlockMenu', {});
    return true;
  },
});

/** With nothing to edit in a block, writing goes on below it. */
const editOrContinue = (state, dispatch) => {
  const { blocks } = state.selection;
  return editText(state, dispatch) || addLine(blocks[blocks.length - 1].pos)(state, dispatch);
};

/** The cursor at the start (-1) or the end (1) of what is selected. */
const leaveTo = side => (state, dispatch) => {
  const { blocks } = state.selection;
  const { pos, end } = side < 0 ? blocks[0] : blocks[blocks.length - 1];
  const text = Selection.findFrom(state.doc.resolve(side < 0 ? pos : end), -side, true);
  if (text) dispatch(state.tr.setSelection(text).scrollIntoView());
  return true;
};

/** The keys that mean something else while blocks are selected. */
const selectionKeys = {
  Enter: () => editOrContinue,
  Backspace: () => deleteBlocks,
  Delete: () => deleteBlocks,
  ArrowDown: view => selectNext(1, isSeen(view)),
  ArrowUp: view => selectNext(-1, isSeen(view)),
  ArrowLeft: () => leaveTo(-1),
  ArrowRight: () => leaveTo(1),
  'Shift-ArrowDown': () => extendSelection(1),
  'Shift-ArrowUp': () => extendSelection(-1),
};

/**
 * Tab moves selected items in and out, by the commands of whoever makes the
 * lists. It stays here even if they cannot go: only outside a list is it the
 * way to the next field.
 */
const nestKeys = editor => ['Tab', 'Shift-Tab'].reduce((keys, key) => ({
  ...keys,
  [key]: () => {
    const { state, commands } = editor;
    if (!hasBlocks(state) || !state.selection.blocks.some(({ node }) => isItem(node))) return false;
    if (key === 'Tab') commands.sinkListItem();
    else commands.liftListItem();
    return true;
  },
}), {});

/** `Mod-Alt-1` and the like, on every selected block. */
function kindKeys(editor, kinds) {
  return kinds.filter(kind => kind.shortcut).reduce((keys, kind) => ({
    ...keys,
    [kind.shortcut]: () => {
      if (!hasBlocks(editor.state)) return false;
      if (!kind.turnInto) {
        // Something to insert, which the core does from the text.
        editText(editor.state, editor.view.dispatch);
        return false;
      }
      const text = kinds.find(({ id }) => id === 'text');
      turnBlocksInto(editor, commonKind(editor.state, kinds) === kind ? text : kind);
      return true;
    },
  }), {});
}

const isTyping = event => event.keyCode === 229
  || (event.key.length === 1 && !event.metaKey && (!event.ctrlKey || event.altKey));

/**
 * Typing never replaces selected blocks. The cursor goes back to the text and
 * the browser types there, so input rules and input methods work as ever.
 */
function typeInText(view, event) {
  if (!hasBlocks(view.state) || !isTyping(event)) return false;
  if (editText(view.state, view.dispatch)) return false;
  // A picture or a line has no text to type in.
  event.preventDefault();
  return true;
}

/**
 * A press leaves the selection before the browser acts on it: it would take
 * the selected blocks for text to drag away. With Shift it selects up to there.
 */
function onMousedown(view, event) {
  const { state } = view;
  if (event.button !== 0 || !hasBlocks(state)) return false;
  const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!found) return false;
  if (event.shiftKey) {
    event.preventDefault();
    return selectBlock(state.selection.anchorPos, found.pos)(state, view.dispatch);
  }
  view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(found.pos))));
  return false;
}

function tint(state) {
  if (!hasBlocks(state)) return null;
  return DecorationSet.create(state.doc, state.selection.blocks.map(({ pos, end }) => (
    Decoration.node(pos, end, { class: 'rn-md-selected-block' })
  )));
}

const selectionPlugin = ({ variant, isTouch }) => new Plugin({
  key: blocksKey,
  state: {
    init: () => ({ isMenuOpen: false }),
    apply: (tr, previous) => tr.getMeta(blocksKey) || previous,
  },
  props: {
    attributes: state => ({
      class: [
        variant === 'default' && !isTouch && 'rn-md-has-handle',
        blocksKey.getState(state).isMenuOpen && 'rn-md-block-menu-open',
      ].filter(Boolean).join(' '),
    }),
    decorations: tint,
    handleKeyDown: typeInText,
    handleDOMEvents: { mousedown: onMousedown },
    // The default scrolls to an end of the selection, which is past the block.
    handleScrollToSelection(view) {
      if (!hasBlocks(view.state)) return false;
      const { blocks, headPos } = view.state.selection;
      const head = blocks.find(({ pos, end }) => pos <= headPos && headPos < end);
      const element = view.nodeDOM(head.pos);
      if (!element || !element.scrollIntoView) return false;
      element.scrollIntoView({ block: 'nearest' });
      return true;
    },
  },
});

/** Everything but Escape. Before the core's keys, after menus and tables. */
const BlockKeys = context => Extension.create({
  name: 'blockKeys',
  priority: 1200,

  addKeyboardShortcuts() {
    const { editor } = this;
    const always = editingKeys(editor);
    const keys = { ...kindKeys(editor, context.blocks), ...nestKeys(editor) };
    Object.keys(always).forEach((key) => {
      keys[key] = () => always[key](editor.state, editor.view.dispatch) || hasBlocks(editor.state);
    });
    Object.keys(selectionKeys).forEach((key) => {
      keys[key] = () => {
        if (!hasBlocks(editor.state)) return false;
        selectionKeys[key](editor.view)(editor.state, editor.view.dispatch);
        // Handled even with nowhere to go, or the browser moves a cursor.
        return true;
      };
    });
    return keys;
  },

  addProseMirrorPlugins: () => [selectionPlugin(context)],
});

/**
 * Escape, after everyone else had a chance at it. In the text it selects the
 * block; with blocks selected it is the host's, whose sheet or dialog closes.
 *
 * This is a DOM event handler because ProseMirror prevents every Escape that
 * reaches its key handling, and hosts take a prevented one for used. One that
 * was used is also stopped: Vuetify's dialog closes whether prevented or not.
 */
const EscapeKey = ({ variant }) => Extension.create({
  name: 'blockEscape',
  priority: 1,

  addProseMirrorPlugins() {
    const onKeydown = (view, event) => {
      if (event.key !== 'Escape') return false;
      if (view.composing || event.isComposing || event.keyCode === 229) {
        // It ends the composition, which is no reason to close anything.
        event.stopPropagation();
        return false;
      }
      const isUsed = view.someProp('handleKeyDown', handle => handle(view, event))
        || (variant !== 'compact' && selectBlocks(view.state, view.dispatch));
      if (isUsed) {
        event.preventDefault();
        event.stopPropagation();
      }
      return true;
    };
    return [new Plugin({ props: { handleDOMEvents: { keydown: onKeydown } } })];
  },
});

export default context => [BlockKeys(context), EscapeKey(context)];
