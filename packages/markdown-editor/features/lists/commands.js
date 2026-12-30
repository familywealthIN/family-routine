import { Extension, InputRule } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep } from '@tiptap/pm/transform';
import { canHoldBlocks } from '../../core/blocks';
import { inFirstLine, isItem, itemDepth, selectedLines } from './structure';
import {
  indent, joinLineBelow, joinListAbove, leaveItem, makeItem, outdent, splitItem, toggleTodos,
  unwrapItem,
} from './transforms';

/**
 * Makes the selected lines items of `listName`: the `command` of a block kind.
 *
 * The core has just made them plain paragraphs (`toText`), out of every list.
 * That suits a heading, but a nested to-do that becomes a bullet should stay
 * where it is. So if any of them was in an item, that is taken back and each
 * line is changed where it stands.
 */
export const toList = listName => ({ tr, dispatch, commands }) => {
  if (!dispatch) return true;
  let first = tr.steps.length;
  while (first > 0 && tr.steps[first - 1] instanceof ReplaceAroundStep) first -= 1;
  const back = tr.mapping.slice(first).invert();
  const before = tr.docs[first] || tr.doc;
  const now = selectedLines(tr.doc, tr.selection);
  const lines = now.map(pos => back.map(pos));
  const wasInItem = lines.some(pos => itemDepth(before.resolve(pos)));
  if (wasInItem) {
    tr.steps.slice(first).map((step, i) => step.invert(tr.docs[first + i])).reverse()
      .forEach(step => tr.step(step));
  }

  const count = tr.steps.length;
  const selected = tr.selection.getBookmark();
  const since = () => tr.mapping.slice(count);
  (wasInItem ? lines : now).forEach((pos) => {
    const at = since().map(pos);
    if (wasInItem) {
      const $line = before.resolve(pos);
      const depth = itemDepth($line);
      // More text of an item whose first line is also selected: goes along.
      if (depth && !inFirstLine($line) && lines.includes($line.start(depth) + 1)) return;
      if (!depth) {
        tr.setSelection(TextSelection.create(tr.doc, at));
        commands.toText();
      }
    }
    makeItem(tr, since().map(pos), listName);
  });
  if (tr.steps.length > count) tr.setSelection(selected.map(since()).resolve(tr.doc));
  return true;
};

/** `- `, `1. ` or `[] ` typed at the start of a paragraph. */
const typed = (find, listName, getAttrs) => new InputRule({
  find,
  handler: ({ state: { tr }, range, match }) => {
    const $from = tr.doc.resolve(range.from);
    if ($from.parent.type.name !== 'paragraph' || $from.parentOffset > 0) return null;
    tr.delete(range.from, range.to);
    return makeItem(tr, range.from, listName, getAttrs(match)) ? undefined : null;
  },
});

/**
 * Tiptap's list commands under their own names, for the core and the phone
 * toolbar. They come later than Tiptap's, so these are the ones that count.
 */
export const ListCommands = Extension.create({
  name: 'listCommands',

  addCommands: () => ({
    splitListItem: () => ({ tr, dispatch }) => {
      if (tr.selection.$from.depth < 2 || !isItem(tr.selection.$from.node(-1))) return false;
      if (dispatch) splitItem(tr);
      return true;
    },
    sinkListItem: () => ({ tr, dispatch }) => indent(tr, !!dispatch),
    liftListItem: () => ({ tr, dispatch }) => outdent(tr, !!dispatch),
  }),

  addInputRules: () => [
    typed(/^[-*+]\s$/, 'bulletList', () => ({})),
    // Three digits at most: "2024. " starts a sentence.
    typed(/^(\d{1,3})[.)]\s$/, 'orderedList', match => ({ start: Number(match[1]) })),
    typed(/^\[([ xX]?)\]\s$/, 'taskList', match => ({ checked: /x/i.test(match[1]) })),
  ],
});

/** Enter in an item. False leaves it to the editor. */
function enter(tr, { marks, splittableMarks }) {
  if (!(tr.selection instanceof TextSelection)) return false;
  if (!tr.selection.empty) tr.deleteSelection();
  const { $from } = tr.selection;
  if ($from.depth < 2 || !isItem($from.node(-1)) || !canHoldBlocks($from)) return false;
  const isEmpty = !$from.parent.childCount;
  if ($from.index(-1) > 0 && !isEmpty) return false;
  if (inFirstLine($from) && isEmpty) {
    leaveItem(tr);
    return true;
  }
  const kept = (marks || ($from.parentOffset ? $from.marks() : []))
    .filter(mark => splittableMarks.includes(mark.type.name));
  splitItem(tr);
  tr.ensureMarks(kept);
  return true;
}

/** Backspace at the start of a line: to plain text first, then up. */
function backspace(tr) {
  const { $cursor } = tr.selection;
  if (!$cursor || $cursor.parentOffset > 0 || !canHoldBlocks($cursor)) return false;
  if (!inFirstLine($cursor)) return joinListAbove(tr);
  unwrapItem(tr, $cursor.before(-1));
  return true;
}

function forwardDelete(tr) {
  const { $cursor } = tr.selection;
  if (!$cursor || $cursor.parentOffset < $cursor.parent.content.size) return false;
  return canHoldBlocks($cursor) && joinLineBelow(tr);
}

/** Tab in a list is always ours: it must not take the focus out of the note. */
const tab = change => (tr) => {
  if (!itemDepth(tr.selection.$from) || !canHoldBlocks(tr.selection.$from)) return false;
  change(tr);
  return true;
};

export const ListKeys = Extension.create({
  name: 'listKeys',
  // Before the editor's own Enter and Backspace.
  priority: 110,

  addKeyboardShortcuts() {
    const { editor } = this;
    const press = change => () => {
      const { tr, storedMarks } = editor.state;
      const { splittableMarks } = editor.extensionManager;
      if (!change(tr, { marks: storedMarks, splittableMarks })) return false;
      if (tr.docChanged) editor.view.dispatch(tr.scrollIntoView());
      return true;
    };
    return {
      Enter: press(enter),
      Backspace: press(backspace),
      'Mod-Backspace': press(backspace),
      'Shift-Backspace': press(backspace),
      Delete: press(forwardDelete),
      'Mod-Delete': press(forwardDelete),
      Tab: press(tab(indent)),
      'Shift-Tab': press(tab(outdent)),
      'Mod-Enter': press(tr => canHoldBlocks(tr.selection.$from) && toggleTodos(tr)),
    };
  },
});

/** The same promise for Tab in the code or the table in an item, if they pass. */
export const ListTabGuard = Extension.create({
  name: 'listTabGuard',
  priority: 1,

  addKeyboardShortcuts() {
    const stay = () => itemDepth(this.editor.state.selection.$from) > 0;
    return { Tab: stay, 'Shift-Tab': stay };
  },
});
