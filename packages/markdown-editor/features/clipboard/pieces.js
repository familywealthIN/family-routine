/**
 * What a slice of the document is worth on its own: words of one line, or
 * whole blocks. The slice of a selection carries everything around it, down
 * from the document, and nobody meant to copy the three lists an item is in.
 */
import { Fragment, Slice } from '@tiptap/pm/model';

export const isList = node => !!node && /^(bulletList|orderedList|taskList)$/.test(node.type.name);
export const isItem = node => !!node && /^(list|task)Item$/.test(node.type.name);

export const childrenOf = (parent) => {
  const nodes = [];
  parent.forEach(node => nodes.push(node));
  return nodes;
};

const isInline = content => !!content.firstChild && content.firstChild.isInline;
const holdsCells = node => /^(row|table)$/.test((node && node.type.spec.tableRole) || '');

/** The textblock that everything in the slice is in, or null. */
function onlyLine({ content, openStart, openEnd }) {
  let node = content;
  for (let depth = Math.min(openStart, openEnd); depth > 0; depth -= 1) {
    if (node.childCount !== 1 || holdsCells(node.firstChild)) return null;
    node = node.firstChild;
    if (node.isTextblock) return node;
  }
  return null;
}

/**
 * The first block of a selection that began somewhere inside it. A toggle
 * without its title, or an item without its text, is not worth keeping: what
 * was in it comes out.
 */
function startingAt(node) {
  if (node.isTextblock || !node.childCount || holdsCells(node)) return [node];
  const startOf = ([first, ...rest]) => [...startingAt(first), ...rest];
  const [head, ...tail] = childrenOf(node);
  if (!isList(node)) {
    const inside = Fragment.from(startOf([head, ...tail]));
    return node.type.validContent(inside) ? [node.copy(inside)] : childrenOf(inside);
  }
  const inside = startOf(childrenOf(head));
  if (!isList(head.firstChild)) {
    return [node.copy(Fragment.from([head.copy(Fragment.from(inside)), ...tail]))];
  }
  if (!tail.length) return inside;
  const last = inside[inside.length - 1];
  return last.type === node.type
    ? [...inside.slice(0, -1), last.copy(last.content.append(Fragment.from(tail)))]
    : [...inside, node.copy(Fragment.from(tail))];
}

/** How deep the text at one side of `node` is, counting `node` itself. */
function depthOf(node, side) {
  if (!node || node.isLeaf) return 0;
  return node.isTextblock ? 1 : 1 + depthOf(node[side], side);
}

/** Lists around `items` and a table around rows, so they can stand alone. */
function standing(schema, nodes) {
  const { contentMatch } = schema.topNodeType;
  return nodes.reduce((done, node) => {
    const [wrapper, ...more] = contentMatch.findWrapping(node.type) || [];
    const last = done[done.length - 1];
    if (!wrapper || more.length) return [...done, node];
    return last && last.type === wrapper
      ? [...done.slice(0, -1), last.copy(last.content.addToEnd(node))]
      : [...done, wrapper.create(null, node)];
  }, []);
}

/**
 * `slice` without what is only around it: inline content when it is part of
 * one line, else blocks that can stand in a document. `isWhole(level)` tells
 * whether the wrapper that many levels down was selected from start to end.
 */
export function trim(schema, slice, isWhole = () => false) {
  const { content } = slice;
  if (!content.childCount || isInline(content) || holdsCells(content.firstChild)) return slice;

  const line = onlyLine(slice);
  if (line) {
    // Lines of code are only code in their block. And a heading that was
    // selected as a whole is one again on an empty line.
    const isBlock = line.type.spec.code
      ? /\n/.test(line.textContent)
      : line.type.name === 'heading' && isWhole(slice.openStart);
    if (isBlock) return new Slice(Fragment.from(line), 1, 1);
    return new Slice(line.type.spec.code ? Fragment.from(schema.text(line.textContent)) : line.content, 0, 0);
  }

  let nodes = childrenOf(content);
  let level = 1;
  while (level < Math.min(slice.openStart, slice.openEnd) && nodes.length === 1
    && !isList(nodes[0]) && !isWhole(level)
    && schema.topNodeType.validContent(nodes[0].content)) {
    nodes = childrenOf(nodes[0]);
    level += 1;
  }
  const { openStart, openEnd } = slice;
  if (openStart) nodes = [...startingAt(nodes[0]), ...nodes.slice(1)];
  nodes = standing(schema, nodes);
  // Selected from the end of a heading, or down to the start of the next one:
  // that is a new line and no heading.
  const isBare = node => node.isTextblock && !node.childCount;
  const last = nodes.length - 1;
  if (openStart && isBare(nodes[0])) nodes[0] = schema.nodes.paragraph.create();
  if (openEnd && isBare(nodes[last])) nodes[last] = schema.nodes.paragraph.create();
  // From a wrapper open on both sides ProseMirror would write only the inside,
  // and other apps make nothing of an item without its list.
  const deepest = nodes.length === 1 && nodes[0].childCount === 1 ? 1 : Infinity;
  const open = (depth, node, side) => (
    Math.max(0, Math.min(depth - level + 1, depthOf(node, side), deepest))
  );
  return new Slice(
    Fragment.from(nodes),
    open(openStart, nodes[0], 'firstChild'),
    open(openEnd, nodes[last], 'lastChild'),
  );
}

/** A trimmed slice as blocks. */
export function blocksOf(schema, { content }) {
  return standing(schema, childrenOf(content));
}

/**
 * `node`, or null for an empty line at the edge of a selection. A bullet with
 * nothing after it is there only because the selection touched its item.
 */
function withoutEmptyEdge(node, side) {
  if (!isList(node) && !isItem(node)) return node.isTextblock && !node.childCount ? null : node;
  const children = childrenOf(node);
  const at = side === 'firstChild' ? 0 : children.length - 1;
  const edge = withoutEmptyEdge(children[at], side);
  // The text of an item with a list below it has to be there.
  if (!edge && at === 0 && children.length > 1 && isItem(node)) return node;
  children.splice(at, 1, ...(edge ? [edge] : []));
  return children.length ? node.copy(Fragment.from(children)) : null;
}

/** A trimmed slice as blocks to write down, with nothing empty around them. */
export function blocksToWrite(schema, slice) {
  const blocks = blocksOf(schema, slice);
  if (slice.openStart) blocks.splice(0, 1, withoutEmptyEdge(blocks[0], 'firstChild'));
  const last = blocks.length - 1;
  if (slice.openEnd && blocks[last]) {
    blocks.splice(last, 1, withoutEmptyEdge(blocks[last], 'lastChild'));
  }
  return blocks.filter(Boolean);
}
