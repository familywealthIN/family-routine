/**
 * Where a dragged block lands. The height of the pointer picks the gap between
 * two blocks. A gap can be several places, such as after a nested item and
 * after the item it is in; how far the pointer went sideways picks among them.
 */
import { ownText } from './structure';

/** This much sideways is a wobble. */
const SLACK = 4;
/** Into a block that has nothing in it yet only on purpose. */
const NEST = 8;

/** Where the first block inside `row` would go, or null when it takes none. */
function inside(view, row) {
  const { node, pos, end } = row;
  if (node.isTextblock || node.isAtom || node.type.spec.tableRole || !ownText(row)) return null;
  // A toggle keeps its blocks one level further in.
  const { lastChild } = node;
  const isWrapped = !lastChild.isTextblock && !lastChild.isAtom && !lastChild.type.isInGroup('block');
  const line = view.coordsAtPos(ownText({ node, pos }).from);
  return { pos: end - (isWrapped ? 2 : 1), left: line.left, isNew: true };
}

/** The places in the gap between the rows `above` and `below`. */
function placesBetween(view, above, below) {
  const places = below ? [{ pos: below.pos, left: below.left, owner: below.owner }] : [];
  if (!above || (below && below.owner === above)) return places;
  const child = inside(view, above);
  if (child) places.push(child);
  const last = below ? below.owner : null;
  for (let row = above; row && row !== last; row = row.owner) {
    if (!below || row.owner !== last) places.push({ pos: row.end, left: row.left });
  }
  return places;
}

/**
 * The place for a block that started at `startLeft`, with the pointer at `y`
 * and moved sideways by `dx`: `{ pos, left, y }`, or null.
 */
export function dropPlace(view, rows, { y, dx, startLeft }) {
  if (!rows.length) return null;
  const index = rows.filter(({ top, bottom }) => (top + bottom) / 2 < y).length;
  const above = rows[index - 1];
  const below = rows[index];
  const left = startLeft + dx;
  const fits = place => (place.isNew && place.left > startLeft + SLACK
    ? place.left + NEST <= left : place.left <= left + SLACK);
  const places = placesBetween(view, above, below).sort((a, b) => b.left - a.left);
  const place = places.find(fits) || places[places.length - 1];
  const line = above && below ? (above.bottom + below.top) / 2 : (above ? above.bottom + 2 : below.top - 2);
  return { pos: place.pos, left: place.left, y: line };
}
