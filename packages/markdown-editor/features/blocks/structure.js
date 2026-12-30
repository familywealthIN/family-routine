/**
 * What a person would call a block, which is not quite what the document is
 * made of. A list is not a block, its items are; the first line of an item, a
 * quote or a callout is that block's own text, and only what follows it is
 * inside it; a table is one block, whatever is in its cells.
 *
 * Everything here reads a document and changes nothing. A block is
 * `{ node, pos, end }`, with `pos` right before the node.
 */
import { Fragment } from '@tiptap/pm/model';

export const isItem = node => /^(list|task)Item$/.test(node.type.name);
export const isList = node => !!node.firstChild && isItem(node.firstChild);
export const isBlock = node => isItem(node) || (node.type.isInGroup('block') && !isList(node));

/** Blocks may be somewhere inside. Not so for text, pictures and tables. */
const holdsBlocks = node => !node.isTextblock && !node.isAtom && !node.type.spec.tableRole;

/** Whether the first child is the block's own line rather than a block in it. */
const hasOwnLine = node => isBlock(node)
  && !!node.firstChild && isBlock(node.firstChild) && !holdsBlocks(node.firstChild);

/** The blocks directly inside `node`, or in the document when `pos` is -1. */
export function childBlocks(node, pos = -1) {
  const blocks = [];
  const collect = (parent, start, skipped) => parent.forEach((child, offset, index) => {
    if (index < skipped) return;
    const at = start + offset;
    if (isBlock(child)) blocks.push({ node: child, pos: at, end: at + child.nodeSize });
    // A list, or what wraps the body of a toggle.
    else if (holdsBlocks(child)) collect(child, at + 1, 0);
  });
  if (holdsBlocks(node)) collect(node, pos + 1, hasOwnLine(node) ? 1 : 0);
  return blocks;
}

/**
 * The blocks around `pos`, outermost first, each with its `index` among its
 * `siblings`. A position between two blocks belongs to the one after it.
 */
export function trail(doc, pos) {
  const path = [];
  let siblings = childBlocks(doc);
  while (siblings.length) {
    let index = siblings.findIndex(block => pos < block.end);
    if (path.length ? index < 0 || siblings[index].pos > pos : false) break;
    if (index < 0) index = siblings.length - 1;
    const block = siblings[index];
    path.push({ ...block, index, siblings });
    siblings = childBlocks(block.node, block.pos);
  }
  return path;
}

/** The innermost block around `pos`. */
export function blockAround(doc, pos) {
  return trail(doc, pos).pop() || null;
}

/**
 * The blocks from the one at `a` to the one at `b`. When they are not side by
 * side, the ones that hold them are, so nothing is ever half selected.
 *
 * Returns the `blocks`, their `siblings` with the `first` and `last` index
 * among them, and the `owner` they are all inside of, if any.
 */
export function blocksBetween(doc, a, b) {
  const one = trail(doc, a);
  const other = trail(doc, b);
  let depth = 0;
  while (one[depth + 1] && other[depth + 1] && one[depth].pos === other[depth].pos) depth += 1;
  const { siblings } = one[depth];
  const first = Math.min(one[depth].index, other[depth].index);
  const last = Math.max(one[depth].index, other[depth].index);
  return {
    blocks: siblings.slice(first, last + 1), siblings, first, last, owner: one[depth - 1] || null,
  };
}

/** Consecutive blocks as ranges of the document: a list ends one. */
export function rangesOf(blocks) {
  return blocks.reduce((ranges, { pos, end }) => {
    const previous = ranges[ranges.length - 1];
    if (previous && previous.to === pos) previous.to = end;
    else ranges.push({ from: pos, to: end });
    return ranges;
  }, []);
}

/** `blocks` as nodes that can stand on their own: items get a list around them. */
export function standalone(doc, blocks) {
  return rangesOf(blocks).reduce((nodes, { from, to }) => {
    const { parent } = doc.resolve(from);
    const inside = [];
    blocks.forEach((block) => {
      if (block.pos >= from && block.end <= to) inside.push(block.node);
    });
    return nodes.concat(isList(parent) ? parent.copy(Fragment.from(inside)) : inside);
  }, []);
}

/** Where the block's own text starts and ends, or null when it has none. */
export function ownText({ node, pos }) {
  if (node.isTextblock) return { from: pos + 1, to: pos + 1 + node.content.size };
  const line = holdsBlocks(node) ? node.firstChild : null;
  return line && line.isTextblock ? { from: pos + 2, to: pos + 2 + line.content.size } : null;
}
