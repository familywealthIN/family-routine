import { Extension } from '@tiptap/core';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import { unwrapBlock } from '../../core/commands';
import {
  hiddenDepth, isTitle, isToggle, isWriting, joinToTitle, titleEnd,
} from './structure';

/** The formatting that goes on in a new line, as Enter does everywhere else. */
function marksToKeep(tr, { state, extensionManager }) {
  const { $from } = tr.selection;
  const marks = state.storedMarks || ($from.parentOffset ? $from.marks() : []);
  return marks.filter(mark => extensionManager.splittableMarks.includes(mark.type.name));
}

/**
 * Enter in a title. The rest of the title goes to a new line: inside when the
 * toggle is open, below it when it is closed.
 */
function enter(tr, editor) {
  if (!isTitle(tr.selection.$from.parent)) return false;
  if (!tr.selection.empty) tr.deleteSelection();

  const { $from } = tr.selection;
  const { paragraph } = tr.doc.type.schema.nodes;
  const title = $from.parent;
  const toggle = $from.node(-1);
  const start = $from.before(-1);
  if (!title.childCount && toggle.childCount === 1) return !!unwrapBlock(tr, start);
  // As in any line: the text moves down, and the cursor with it.
  if (title.childCount && !$from.parentOffset) return !!tr.insert(start, paragraph.create());

  const marks = marksToKeep(tr, editor);
  let line = $from.pos + 2;
  if (toggle.attrs.open) {
    tr.split($from.pos, 1, [{ type: paragraph }]);
  } else {
    const rest = title.content.cut($from.parentOffset);
    const below = start + toggle.nodeSize - rest.size;
    tr.delete($from.pos, $from.end()).insert(below, paragraph.create(null, rest));
    line = below + 1;
  }
  tr.setSelection(TextSelection.create(tr.doc, line));
  if (marks.length) tr.ensureMarks(marks);
  return true;
}

/**
 * Backspace at the start of a title leaves the text without the toggle. From
 * the first line inside, or the line below a closed toggle, it goes on in the
 * title, which is the line above on screen.
 */
function backspace(tr) {
  const { $from, empty } = tr.selection;
  if (!empty || $from.parentOffset || !$from.depth) return false;
  if (isTitle($from.parent)) return !!unwrapBlock(tr, $from.before(-1));
  if (!isWriting($from.parent)) return false;

  const pos = $from.before();
  const { nodeBefore } = tr.doc.resolve(pos);
  if (isTitle(nodeBefore)) return !!joinToTitle(tr, pos - 1, pos);
  if (!isToggle(nodeBefore) || nodeBefore.attrs.open) return false;
  return !!joinToTitle(tr, titleEnd(tr.doc, pos - nodeBefore.nodeSize), pos);
}

/** Delete at the end of a title: the next line on screen goes on in it. */
function deleteAfterTitle(tr) {
  const { $from } = tr.selection;
  const toggle = $from.node(-1);
  const isShut = !toggle.attrs.open || toggle.childCount === 1;
  const pos = isShut ? $from.after(-1) : $from.after();
  const next = tr.doc.resolve(pos).nodeAfter;
  if (isWriting(next)) return !!joinToTitle(tr, $from.pos, pos);
  if (!isShut) return false;
  if (next && NodeSelection.isSelectable(next)) {
    tr.setSelection(NodeSelection.create(tr.doc, pos));
  }
  return true;
}

function forwardDelete(tr) {
  const { $from, empty } = tr.selection;
  if (!empty || !$from.parent.isTextblock || $from.pos !== $from.end()) return false;
  if (isTitle($from.parent)) return deleteAfterTitle(tr);

  const pos = $from.after();
  if (!isToggle(tr.doc.resolve(pos).nodeAfter) || !isWriting($from.parent)) return false;
  if ($from.parent.childCount) {
    unwrapBlock(tr, pos);
    tr.join(pos);
  } else {
    tr.delete($from.before(), pos);
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + 1));
  }
  return true;
}

/** The place in `line`'s textblock right above or below the cursor. */
function sameColumn(view, line) {
  const { left } = view.coordsAtPos(view.state.selection.head);
  const { top, bottom } = view.coordsAtPos(line.from);
  const found = view.posAtCoords({ left, top: (top + bottom) / 2 });
  const isThere = found && view.state.doc.resolve(found.pos).sameParent(line.$from);
  return isThere ? TextSelection.create(view.state.doc, found.pos) : line;
}

/**
 * Arrow keys go past what a closed toggle hides. Browsers do so by themselves
 * inside text, but not ProseMirror, which moves on from images and the like.
 */
function moveAcross({ view, state: { doc, selection } }, key) {
  const forward = key === 'down' || key === 'right';
  const isText = selection instanceof TextSelection;
  if (isText && (!selection.empty || !view.endOfTextblock(key))) return false;

  const $edge = forward ? selection.$to : selection.$from;
  const edge = $edge.parent.isTextblock ? $edge[forward ? 'after' : 'before']() : $edge.pos;
  const next = Selection.findFrom(doc.resolve(edge), forward ? 1 : -1);
  const depth = next ? hiddenDepth(next.$from) : 0;
  if (!depth) return false;

  const target = forward
    ? Selection.findFrom(doc.resolve(next.$from.after(depth)), 1)
    : TextSelection.create(doc, titleEnd(doc, next.$from.before(depth)));
  // Nothing below: stay, rather than let anything look inside.
  if (!target) return true;
  const isLine = isText && target instanceof TextSelection && (key === 'up' || key === 'down');
  view.dispatch(view.state.tr
    .setSelection(isLine ? sameColumn(view, target) : target)
    .scrollIntoView());
  return true;
}

export const ToggleKeys = Extension.create({
  name: 'toggleKeys',
  // Before lists and the editor's own keys, after the menus.
  priority: 1000,

  addKeyboardShortcuts() {
    const { editor } = this;
    const run = (act) => {
      const { tr } = editor.state;
      if (!act(tr, editor)) return false;
      editor.view.dispatch(tr.scrollIntoView());
      return true;
    };
    // Right after typing `>> `, Backspace takes that back instead.
    const undoTyping = tr => backspace(tr) && editor.can().undoInputRule();
    return {
      Enter: () => run(enter),
      'Shift-Enter': () => run(enter),
      'Mod-Enter': () => editor.commands.switchToggle(),
      Backspace: () => (
        undoTyping(editor.state.tr) ? editor.commands.undoInputRule() : run(backspace)
      ),
      Delete: () => run(forwardDelete),
      ArrowUp: () => moveAcross(editor, 'up'),
      ArrowDown: () => moveAcross(editor, 'down'),
      ArrowLeft: () => moveAcross(editor, 'left'),
      ArrowRight: () => moveAcross(editor, 'right'),
    };
  },
});
