import { Extension } from '@tiptap/core';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { Plugin } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import { isList } from './structure';

/** Where two lists of one kind meet in the parts of `doc` that `mapping` changed. */
function seams(doc, mapping) {
  const found = new Set();
  mapping.maps.forEach((map, index) => {
    const later = mapping.slice(index + 1);
    map.forEach((oldFrom, oldTo, newFrom, newTo) => {
      const from = later.map(newFrom, -1);
      const to = later.map(newTo, 1);
      const [start, end] = [Math.max(0, from - 1), Math.min(doc.content.size, to + 1)];
      doc.nodesBetween(start, end, (node, pos, parent, at) => {
        if (at > 0 && pos >= from && pos <= to && isList(node)
          && parent.child(at - 1).type === node.type) found.add(pos);
        return !node.isTextblock;
      });
    });
  });
  return Array.from(found).sort((a, b) => b - a);
}

/**
 * Joins two lists of one kind when an edit puts them side by side: typing a
 * list below a list, deleting what stood between two, moving a block. Numbers
 * then run on. Lists that were apart when the note was opened stay apart.
 */
export const JoinLists = Extension.create({
  name: 'joinLists',
  addProseMirrorPlugins: () => [new Plugin({
    appendTransaction(transactions, before, { doc, tr }) {
      if (transactions.some(each => isHistoryTransaction(each) || each.getMeta('rnSetValue'))) {
        return null;
      }
      const mapping = new Mapping();
      transactions.forEach(each => mapping.appendMapping(each.mapping));
      const joins = seams(doc, mapping);
      joins.forEach(pos => tr.join(pos));
      return joins.length ? tr : null;
    },
  })],
});
