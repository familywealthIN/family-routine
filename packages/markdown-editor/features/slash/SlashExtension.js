import { Extension, InputRule } from '@tiptap/core';
import { Plugin, Selection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Suggestion } from '@tiptap/suggestion';
import { canHoldBlocks } from '../../core/blocks';
import { emojiNamed } from './emoji';
import { createMenus } from './menus';
import { nextTrigger, slashKey } from './trigger';

/** The menu on show, `{ menu, label, from, to, opened, query, items }`, or null. */
export function shownMenu(state) {
  const { active, trigger } = slashKey.getState(state) || {};
  return active ? trigger : null;
}

/** Closes the menu and leaves the typed text. It stays closed for that text. */
export function closeMenu(editor) {
  editor.view.dispatch(editor.state.tr.setMeta(slashKey, { exit: true }));
}

/** Does what `item` of the open menu says, in place of what was typed. */
export function pickItem(editor, item) {
  const { menu, from, to } = shownMenu(editor.state);
  const { view, storage } = editor;
  // A step of its own: undo brings back the typed words, not an empty line,
  // and does not take what is written next along with it.
  view.dispatch(closeHistory(view.state.tr).setMeta(slashKey, { exit: true }));
  storage.slash.menus[menu].pick(editor, item, { from, to });
  view.dispatch(closeHistory(view.state.tr));
}

/** Opens a menu at the cursor with nothing typed yet. */
function openMenu(editor, id) {
  const { view } = editor;
  if (!editor.isEditable || (id === 'blocks' && !canHoldBlocks(view.state.selection.$to))) return;
  // Focusing may change the state, so read it afterwards.
  view.focus();
  const { tr, selection: { $to }, schema: { nodes } } = view.state;
  if ($to.parent.isTextblock) {
    tr.setSelection(Selection.near($to));
  } else {
    // A selected divider or image: write below it.
    tr.insert($to.pos, nodes.paragraph.create());
    tr.setSelection(Selection.near(tr.doc.resolve($to.pos + 1)));
  }
  view.dispatch(tr.setMeta(slashKey, { open: id }).scrollIntoView());
}

/** Opened by a button there is no `/` in the line, so the line says what typing does. */
function typingHint(state) {
  const shown = shownMenu(state);
  if (!shown || !shown.opened) return null;
  const { $from } = state.selection;
  if ($from.parent.childCount) return null;
  return DecorationSet.create(state.doc, [Decoration.node($from.before(), $from.after(), {
    class: 'rn-md-slash-hint', 'data-hint': 'Type to filter',
  })]);
}

/**
 * Suggestion looks for one character with a pattern and draws a decoration
 * around the words. Here one instance serves three characters and follows them
 * itself (see trigger.js), and the words are left undrawn: redrawing a word
 * that an input method is composing breaks it. SlashMenu.vue shows the menu.
 */
function menuPlugin({ editor, storage }) {
  const { menus } = storage;
  let trigger = null;
  const suggestion = Suggestion({
    editor,
    pluginKey: slashKey,
    shouldResetDismissed: () => true,
    render: () => ({ onKeyDown: ({ event }) => storage.onKeyDown(event) }),
    findSuggestionMatch: () => {
      if (!trigger) return null;
      const { menu, from, to, query, items, opened } = trigger;
      if (!items.length && menus[menu].quiet && !opened) return null;
      return { range: { from, to }, query, text: query };
    },
  }).spec;

  return new Plugin({
    key: slashKey,
    props: { handleKeyDown: suggestion.props.handleKeyDown, decorations: typingHint },
    state: {
      init: () => ({ ...suggestion.state.init(), trigger: null }),
      apply(tr, previous, oldState, state) {
        trigger = editor.isEditable ? nextTrigger(tr, previous.trigger, menus, editor.view) : null;
        return { ...suggestion.state.apply(tr, previous, oldState, state), trigger };
      },
    },
  });
}

/** `:smile:` typed in full. Not after a digit or a colon: 10:30:15, ::before. */
const emojiRule = () => new InputRule({
  find: /(?:^|[^\w:])(:([a-z0-9_+-]+):)$/i,
  handler({ state, range, match }) {
    const character = emojiNamed(match[2].toLowerCase());
    // The match may include the space or bracket before it.
    if (character) state.tr.insertText(character, range.to - match[1].length, range.to);
  },
});

export const createSlashExtension = context => Extension.create({
  name: 'slash',
  // Before lists, tables and block shortcuts, which also want Enter and Tab.
  priority: 5000,

  addStorage: () => ({
    menus: createMenus(context),
    /** Set by SlashMenu.vue while it is mounted; true means the key was used. */
    onKeyDown: () => false,
  }),

  onBeforeCreate() {
    this.editor.on('openBlocks', () => openMenu(this.editor, 'blocks'));
    this.editor.on('openEmoji', () => openMenu(this.editor, 'emoji'));
  },

  addInputRules: () => [emojiRule()],

  addProseMirrorPlugins() {
    return [menuPlugin(this)];
  },
});
