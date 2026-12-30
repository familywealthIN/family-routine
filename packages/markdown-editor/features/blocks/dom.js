/** Where blocks are on the screen. */
import { TextSelection } from '@tiptap/pm/state';
import { childBlocks, isItem, ownText } from './structure';

/** False for what a closed toggle hides, however it does that. */
export function isShown(element) {
  if (!element || !element.getClientRects) return false;
  return element.checkVisibility ? element.checkVisibility() : element.getClientRects().length > 0;
}

function rectOf(view, { pos }) {
  const element = view.nodeDOM(pos);
  return isShown(element) ? element.getBoundingClientRect() : null;
}

/** The left edge of `block`; for an item, of its list, where the markers are. */
function leftOf(view, { node, pos }) {
  const element = view.nodeDOM(isItem(node) ? view.state.doc.resolve(pos).before() : pos);
  return element.getBoundingClientRect().left;
}

/**
 * Where the handle of the last block of `path` goes: beside the block, or
 * beside what holds it where that has an edge of its own to keep clear.
 */
export function handleLeft(view, path) {
  return path.slice(0, -1).reduceRight(
    (left, owner) => (isItem(owner.node) ? left : leftOf(view, owner)),
    leftOf(view, path[path.length - 1]),
  );
}

/** Taller than any line of text: one that starts with a picture. */
const TALL = 48;

/** The first line of `block`, as `{ top, bottom }`. */
export function firstLine(view, block) {
  const { top, bottom } = rectOf(view, block);
  const text = ownText(block);
  const line = text && view.coordsAtPos(text.from);
  if (line && line.bottom - line.top <= TALL) return line;
  if (line) return { top: line.top + 4, bottom: line.top + 28 };
  if (bottom - top <= 40) return { top, bottom };
  if (!block.node.isAtom) {
    const inside = TextSelection.near(view.state.doc.resolve(block.pos + 1));
    if (inside.head < block.end) return view.coordsAtPos(inside.head);
  }
  return { top: top + 4, bottom: top + 28 };
}

/** The last of `blocks` that starts above `y`, or the next one when it is nearer. */
function nearest(view, blocks, y) {
  let low = 0;
  let high = blocks.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const rect = rectOf(view, blocks[middle]);
    if (rect && rect.top <= y) low = middle;
    else high = middle - 1;
  }
  const rect = rectOf(view, blocks[low]);
  const next = blocks[low + 1] && rectOf(view, blocks[low + 1]);
  if (rect && next && y > rect.bottom && next.top - y < y - rect.bottom) low += 1;
  return blocks[low];
}

/** The blocks at height `y`, outermost first; none above or below the text. */
export function pathAt(view, y) {
  const path = [];
  let blocks = childBlocks(view.state.doc);
  while (blocks.length) {
    const block = nearest(view, blocks, y);
    const rect = rectOf(view, block);
    // Above the first block inside, it is still the line of what holds it.
    const reach = path.length ? 0 : 8;
    if (!rect || y < rect.top - reach || (!path.length && y > rect.bottom + reach)) break;
    path.push(block);
    blocks = childBlocks(block.node, block.pos);
  }
  return path;
}

/**
 * The blocks that show, top to bottom, without `hidden` and what is in them.
 * Each has its `owner`, `left`, `top`, and as `bottom` the end of its own line
 * or, with nothing in it, of all of it.
 */
export function visibleRows(view, hidden) {
  const rows = [];
  const walk = (blocks, owner) => blocks.forEach((block) => {
    const rect = rectOf(view, block);
    if (!rect || hidden.some(({ pos }) => pos === block.pos)) return;
    const row = {
      ...block, owner, left: leftOf(view, block), top: rect.top, bottom: rect.bottom,
    };
    rows.push(row);
    walk(childBlocks(block.node, block.pos), row);
    const next = rows[rows.indexOf(row) + 1];
    if (next) row.bottom = Math.min(row.bottom, next.top);
  });
  walk(childBlocks(view.state.doc), null);
  return rows;
}
