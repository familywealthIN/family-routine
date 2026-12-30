/** Adding and removing blocks on a transaction, keeping lists in one piece. */
import { Fragment } from '@tiptap/pm/model';
import { isList } from './structure';

/** Two lists of a kind that end up side by side become one. */
function joinLists(tr, pos) {
  const { nodeBefore, nodeAfter } = tr.doc.resolve(pos);
  if (nodeBefore && nodeAfter && nodeBefore.type === nodeAfter.type
    && isList(nodeBefore) && isList(nodeAfter)) tr.join(pos);
}

/**
 * Puts `nodes` (lists, never bare items) at `pos`, which is between two blocks
 * or two items. Items join a list of their kind; anything else splits it.
 *
 * Returns where each block or item of `nodes` starts afterwards, or null when
 * the schema has no room for them there.
 */
export function insertBlocks(tr, pos, nodes) {
  let at = pos;
  let $at = tr.doc.resolve(at);
  let content = Fragment.from(nodes);
  if (isList($at.parent)) {
    const list = $at.parent;
    if (nodes.every(node => node.type === list.type)) {
      content = nodes.reduce((all, node) => all.append(node.content), Fragment.empty);
    } else {
      if ($at.parentOffset === 0) at = $at.before();
      else if ($at.parentOffset === list.content.size) at = $at.after();
      else {
        tr.split(at);
        at += 1;
      }
      $at = tr.doc.resolve(at);
    }
  }
  if (!$at.parent.canReplace($at.index(), $at.index(), content)) return null;
  tr.insert(at, content);

  const starts = [];
  content.forEach((node, offset) => {
    if (isList(node)) node.forEach((item, itemOffset) => starts.push(at + offset + itemOffset + 1));
    else starts.push(at + offset);
  });
  const done = tr.steps.length;
  joinLists(tr, at + content.size);
  joinLists(tr, at);
  const joined = tr.mapping.slice(done);
  return starts.map(start => joined.map(start));
}

/** Removes `from`-`to`, whole blocks, and a list or quote left empty by it. */
function removeRange(tr, from, to) {
  let $from = tr.doc.resolve(from);
  let end = to;
  while ($from.depth && $from.parentOffset === 0 && end === $from.end()
    && (isList($from.parent) || $from.parent.type.name === 'blockquote')) {
    end = $from.after();
    $from = tr.doc.resolve($from.before());
  }
  const { parent, pos } = $from;
  if (parent.canReplace($from.index(), tr.doc.resolve(end).index())) tr.delete(pos, end);
  else tr.replaceWith(pos, end, tr.doc.type.schema.nodes.paragraph.create());
  joinLists(tr, pos);
}

export function removeRanges(tr, ranges) {
  const before = tr.steps.length;
  ranges.forEach(({ from, to }) => {
    const mapping = tr.mapping.slice(before);
    removeRange(tr, mapping.map(from, 1), mapping.map(to, -1));
  });
}
