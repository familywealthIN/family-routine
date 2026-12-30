import { Extension } from '@tiptap/core';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { Slice } from '@tiptap/pm/model';
import { Plugin, Selection, TextSelection } from '@tiptap/pm/state';
import { Mapping, ReplaceAroundStep } from '@tiptap/pm/transform';
import { hiddenDepth, isToggle, titleEnd } from './structure';

/** Undo and `set` bring back a document as it was, and are left at that. */
const isRestoring = tr => isHistoryTransaction(tr) || !!tr.getMeta('rnSetValue');

/**
 * Where a toggle starts that lost its title because text was deleted from
 * above it into it, or null. The schema gives it an empty title, but nobody
 * asked for a toggle around what is left. The innermost comes first.
 */
function leftover(doc, mapping, { from, to }, old) {
  let found = null;
  old.nodesBetween(from, to, (node, pos) => {
    const end = pos + node.nodeSize;
    if (!isToggle(node) || to >= end || !mapping.mapResult(pos).deletedAcross) return;
    const $end = doc.resolve(mapping.map(end - 1));
    const toggle = $end.parent;
    if (isToggle(toggle) && $end.pos === $end.end() && $end.before() >= mapping.map(from, -1)
      && !toggle.firstChild.childCount && toggle.childCount > 1) found = $end.before();
  });
  return found;
}

function removeLeftovers(tr, transactions, before) {
  if (before.selection.empty || transactions.some(isRestoring)) return;
  const maps = transactions.reduce((all, each) => all.concat(each.mapping.maps), []);
  const next = () => (
    leftover(tr.doc, new Mapping(maps.concat(tr.mapping.maps)), before.selection, before.doc)
  );
  for (let pos = next(); pos !== null; pos = next()) {
    const end = pos + tr.doc.nodeAt(pos).nodeSize;
    tr.step(new ReplaceAroundStep(
      pos, end, titleEnd(tr.doc, pos) + 1, end - 1, Slice.empty, 0,
    ));
  }
}

/** Below the closed toggle at `pos`, on a new line if it is the last block. */
function goBelow(tr, pos) {
  const end = pos + tr.doc.nodeAt(pos).nodeSize;
  const next = Selection.findFrom(tr.doc.resolve(end), 1);
  if (next) {
    tr.setSelection(next);
    return;
  }
  tr.insert(end, tr.doc.type.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, end + 1));
}

/**
 * The cursor is never in text that cannot be seen. If undo, a search or some
 * other code puts it there, the toggle opens.
 */
function showSelection(tr, transactions, before) {
  const { $from, $to, empty } = tr.selection;
  const depth = hiddenDepth($from) || hiddenDepth($to);
  if (!depth) return;
  // Opened by an edit, say a block dropped in it, it closes again with undo.
  const wasEdited = transactions[0].docChanged;
  if (!wasEdited) tr.setMeta('addToHistory', false);

  // "Continue at the end" means below a closed toggle, not inside it.
  if (empty && !wasEdited && $from.pos === Selection.atEnd(before.doc).from) {
    goBelow(tr, $from.before(depth));
    return;
  }
  [$from, $to].forEach(($pos) => {
    for (let at = hiddenDepth($pos); at > 0 && at <= $pos.depth; at += 1) {
      if (isToggle($pos.node(at)) && $pos.index(at) > 0) {
        tr.setNodeAttribute($pos.before(at), 'open', true);
      }
    }
  });
}

export const ToggleGuard = Extension.create({
  name: 'toggleGuard',

  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction(transactions, before, after) {
        const { tr } = after;
        removeLeftovers(tr, transactions, before);
        showSelection(tr, transactions, before);
        return tr.docChanged || tr.selectionSet ? tr : null;
      },
    }),
  ],
});
