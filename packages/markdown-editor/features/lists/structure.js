/** The shape of lists in the document: list > item > first line, then blocks. */

export const isItem = node => /^(list|task)Item$/.test(node.type.name);
export const isList = node => /^(bullet|ordered|task)List$/.test(node.type.name);

/** Each list type and the items it is made of. */
export const ITEM_OF = {
  bulletList: 'listItem',
  orderedList: 'listItem',
  taskList: 'taskItem',
};

/** The depth of the closest item around `$pos`, or 0. */
export function itemDepth($pos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (isItem($pos.node(depth))) return depth;
  }
  return 0;
}

/** Whether `$pos` is in the first line of an item: the text by the marker. */
export const inFirstLine = $pos => $pos.depth > 1 && $pos.parent.isTextblock
  && isItem($pos.node(-1)) && $pos.index(-1) === 0;

/** Where the selected textblocks start, inside. */
export function selectedLines(doc, selection) {
  const lines = [];
  selection.ranges.forEach(({ $from, $to }) => {
    doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.isTextblock) lines.push(pos + 1);
      return !node.isTextblock;
    });
  });
  return lines;
}

/**
 * The selected items, as runs of neighbours: `[{ list, first, last }]` with the
 * position of the list and two indexes. An item counts when any of its own
 * blocks is selected; items inside a selected one come along with it.
 */
export function selectedRuns(doc, selection) {
  const runs = [];
  let coveredTo = -1;
  selection.ranges.forEach(({ $from, $to }) => {
    doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (pos < coveredTo) return false;
      if (!node.isTextblock && !node.isLeaf) return true;
      const $pos = doc.resolve(pos);
      const depth = itemDepth($pos);
      if (!depth) return false;
      const list = $pos.before(depth - 1);
      // An item's text can also go on below the items inside it.
      while (runs.length && runs[runs.length - 1].list > $pos.before(depth)) runs.pop();
      const index = $pos.index(depth - 1);
      const previous = runs[runs.length - 1];
      if (previous && previous.list === list) previous.last = index;
      else runs.push({ list, first: index, last: index });
      coveredTo = $pos.after(depth);
      return false;
    });
  });
  return runs;
}
