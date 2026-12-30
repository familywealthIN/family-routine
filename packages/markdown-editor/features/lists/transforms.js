/**
 * Changes to lists, as steps on a transaction. They move the structure around
 * the text and never the text itself, so cursors and undo keep their places.
 * Lists of one kind that end up side by side are joined later, by joinLists.
 */
import { Fragment, Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep } from '@tiptap/pm/transform';
import {
  inFirstLine, isItem, isList, itemDepth, ITEM_OF, selectedLines, selectedRuns,
} from './structure';

/** Positions from before the steps after `count`, where they are now. */
const mapFrom = (tr, count, pos) => tr.mapping.slice(count).map(pos);

/** Puts the item at `pos` in a list of its own. Returns that list's position. */
function isolateItem(tr, pos) {
  const $pos = tr.doc.resolve(pos);
  const list = $pos.parent;
  const index = $pos.index();
  // What follows is a new list: numbers begin again.
  const split = at => tr.split(at, 1, [{ type: list.type }]);
  if (index < list.childCount - 1) split(pos + $pos.nodeAfter.nodeSize);
  if (index === 0) return pos - 1;
  split(pos);
  return pos + 1;
}

/** Turns the item at `pos`, with all that is in it, into one of `listName`. */
function convertItem(tr, pos, listName, { checked = false, start = 1 } = {}) {
  const { nodes } = tr.doc.type.schema;
  const at = isolateItem(tr, pos);
  const end = at + tr.doc.nodeAt(at).nodeSize;
  const item = nodes[ITEM_OF[listName]];
  // A to-do starts with plain text, whatever the item started with.
  if (item === nodes.taskItem) tr.setBlockType(at + 3, at + 3, nodes.paragraph);
  const wrappers = nodes[listName].create({ start }, item.create({ checked }));
  tr.step(new ReplaceAroundStep(
    at, end, at + 2, end - 2, new Slice(Fragment.from(wrappers), 0, 0), 2, true,
  ));
}

/** Makes the textblock at `$line` the first line of a new list of `listName`. */
function wrapLine(tr, $line, listName, { checked = false, start = 1 } = {}) {
  const { nodes } = tr.doc.type.schema;
  const list = nodes[listName];
  const index = $line.index(-1);
  if (!$line.node(-1).canReplaceWith(index, index + 1, list)) return false;
  if ($line.parent.type !== nodes.paragraph) {
    tr.setBlockType($line.pos, $line.pos, nodes.paragraph);
  }
  const range = tr.doc.resolve($line.pos).blockRange();
  tr.wrap(range, [
    { type: list, attrs: { start } },
    { type: nodes[ITEM_OF[listName]], attrs: { checked } },
  ]);
  return true;
}

/**
 * Makes the line at `pos` a `listName`: an item changes its kind in place and
 * any other text is wrapped where it is. False if it already is one, or there
 * is no room for a list.
 */
export function makeItem(tr, pos, listName, attrs) {
  const $line = tr.doc.resolve(pos);
  if (!inFirstLine($line)) return wrapLine(tr, $line, listName, attrs);
  if ($line.node(-2).type.name === listName) return false;
  convertItem(tr, $line.before(-1), listName, attrs);
  return true;
}

/** Takes the item at `pos` out of its list; its blocks take its place. */
export function unwrapItem(tr, pos) {
  const at = isolateItem(tr, pos);
  const end = at + tr.doc.nodeAt(at).nodeSize;
  tr.step(new ReplaceAroundStep(at, end, at + 2, end - 2, Slice.empty, 0, true));
}

/** Where the item at `index` starts, in a `list` that starts at `pos`. */
function startOf(list, pos, index) {
  let start = pos + 1;
  for (let i = 0; i < index; i += 1) start += list.child(i).nodeSize;
  return start;
}

/** Moves the items `first` to `last` of the list at `pos` into the one above. */
function indentRun(tr, { list: pos, first, last }) {
  const list = tr.doc.nodeAt(pos);
  const inner = list.copy(Fragment.empty);
  const from = startOf(list, pos, first);
  const to = startOf(list, pos, last + 1);
  if (first > 0) {
    const item = list.child(first - 1).copy(Fragment.from(inner));
    tr.step(new ReplaceAroundStep(
      from - 1, to, from, to, new Slice(Fragment.from(item), 1, 0), 1, true,
    ));
    return;
  }
  // The item above is the last one of the list above, of another kind.
  const above = tr.doc.resolve(pos).nodeBefore;
  const item = above.lastChild.copy(Fragment.from(inner));
  const hasRest = last < list.childCount - 1;
  const parts = [above.copy(Fragment.from(item))].concat(hasRest ? list.type.create() : []);
  tr.step(new ReplaceAroundStep(
    pos - 2,
    to + (hasRest ? 0 : 1),
    from,
    to,
    new Slice(Fragment.from(parts), 2, hasRest ? 1 : 0),
    1,
    true,
  ));
}

/** Moves the items `first` to `last` of a nested list out, after their parent. */
function outdentRun(tr, { list: listPos, first, last }) {
  let pos = listPos;
  // An item that was nothing but this list keeps an empty line.
  if (tr.doc.resolve(pos).index() === 0) {
    tr.insert(pos, tr.doc.type.schema.nodes.paragraph.create());
    pos += 2;
  }

  // Whatever follows them in their parent stays below them, as their children.
  const lastIndex = tr.doc.nodeAt(pos).childCount - 1;
  if (last < lastIndex) indentRun(tr, { list: pos, first: last + 1, last: lastIndex });
  const listEnd = pos + tr.doc.nodeAt(pos).nodeSize;
  const parentEnd = tr.doc.resolve(pos).end();
  if (listEnd < parentEnd) {
    const { type, lastChild } = tr.doc.nodeAt(pos);
    const endings = type.create(null, lastChild.copy(Fragment.empty));
    tr.step(new ReplaceAroundStep(
      listEnd - 2, parentEnd, listEnd, parentEnd, new Slice(Fragment.from(endings), 2, 0), 0, true,
    ));
  }

  // Now they are the end of their parent: close it before them, not after.
  const $list = tr.doc.resolve(pos);
  const list = $list.nodeAfter;
  const outer = $list.node(-1);
  const from = startOf(list, pos, first);
  const to = pos + list.nodeSize - 1;
  const remains = first > 0 ? Fragment.from(list.copy(Fragment.empty)) : Fragment.empty;
  const parent = $list.parent.copy(remains);
  const depth = first > 0 ? 2 : 1;
  if (outer.type === list.type) {
    const endings = new Slice(Fragment.from(parent), depth, 0);
    tr.step(new ReplaceAroundStep(
      first > 0 ? from : from - 1, to + 2, from, to, endings, endings.size, true,
    ));
    return;
  }
  // That list is of another kind, so it is split in two around them.
  const above = outer.copy(Fragment.from(parent));
  const hasRest = $list.index(-1) < outer.childCount - 1;
  const parts = [above, list.type.create(null)].concat(hasRest ? outer.type.create() : []);
  tr.step(new ReplaceAroundStep(
    first > 0 ? from : from - 1,
    to + (hasRest ? 2 : 3),
    from,
    to,
    new Slice(Fragment.from(parts), depth + 1, hasRest ? 1 : 0),
    above.nodeSize - depth,
    true,
  ));
}

const canIndent = (doc, { list, first }) => {
  const above = doc.resolve(list).nodeBefore;
  return first > 0 || (!!above && isList(above));
};

const canOutdent = (doc, { list }) => isItem(doc.resolve(list).parent);

/**
 * Runs `change` on each run. The one before may have split the list this one
 * is in, so it is found again by where its first item is now.
 */
function changeRuns(tr, runs, change) {
  const count = tr.steps.length;
  const starts = runs.map(run => startOf(tr.doc.nodeAt(run.list), run.list, run.first));
  runs.forEach(({ first, last }, i) => {
    const $item = tr.doc.resolve(mapFrom(tr, count, starts[i]));
    const index = $item.index();
    change(tr, { list: $item.before(), first: index, last: index + last - first });
  });
}

/**
 * Puts the selected items one level in, under the item above. All or none of
 * them, or their order among each other would change.
 */
export function indent(tr, dispatch = true) {
  const runs = selectedRuns(tr.doc, tr.selection);
  if (!runs.length || !runs.every(run => canIndent(tr.doc, run))) return false;
  if (dispatch) changeRuns(tr, runs, indentRun);
  return true;
}

/** Puts the selected items one level out, those that are not there already. */
export function outdent(tr, dispatch = true) {
  const runs = selectedRuns(tr.doc, tr.selection).filter(run => canOutdent(tr.doc, run));
  if (!runs.length) return false;
  if (dispatch) changeRuns(tr, runs, outdentRun);
  return true;
}

/**
 * Starts a new item at the cursor. A new to-do is not ticked: at the start of
 * a line it goes above, so the text keeps its tick.
 */
export function splitItem(tr) {
  const { $from } = tr.selection;
  const { parent } = $from;
  const item = $from.node(-1);
  const atStart = $from.parentOffset === 0;
  const atEnd = $from.parentOffset === parent.content.size;
  if ($from.index(-1) > 0 && atStart && atEnd) {
    tr.split($from.before(), 1, [{ type: item.type }]);
    return;
  }
  if ($from.index(-1) === 0 && atStart && !atEnd) {
    tr.insert($from.before(-1), item.type.createAndFill());
    return;
  }
  const next = item.maybeChild($from.index(-1) + 1);
  if (atEnd && next && isList(next)) {
    // Right below the line is the start of the list inside it.
    const start = $from.after() + 1;
    tr.insert(start, next.firstChild.type.createAndFill());
    tr.setSelection(TextSelection.create(tr.doc, start + 2));
    return;
  }
  const line = atEnd ? { type: tr.doc.type.schema.nodes.paragraph } : { type: parent.type, attrs: parent.attrs };
  tr.split($from.pos, 2, [{ type: item.type }, line]);
}

/** Moves the empty item at the cursor one level out, or out of the list. */
export function leaveItem(tr) {
  const $item = tr.doc.resolve(tr.selection.$from.before(-1));
  if (!isItem($item.node(-1))) {
    unwrapItem(tr, $item.pos);
    return;
  }
  const outer = $item.node(-2).type.name;
  outdent(tr);
  // With no text of its own to keep, it goes along with the list it joins.
  makeItem(tr, tr.selection.from, outer);
}

/** The first or last textblock in `node`, or null if an atom or code is there. */
function edgeLine(node, edge) {
  let line = node;
  while (line && !line.isTextblock) line = line[edge];
  return line && !line.type.spec.code && !line.isAtom ? line : null;
}

/** Depth from the outside of `node` to the inside of its first or last line. */
function edgeDepth(node, edge) {
  let depth = 1;
  for (let line = node; !line.isTextblock; line = line[edge]) depth += 1;
  return depth;
}

/** Backspace at the start of text that follows a list: joins its last line. */
export function joinListAbove(tr) {
  const { $from } = tr.selection;
  const above = $from.depth && tr.doc.resolve($from.before()).nodeBefore;
  if (!above || !isList(above) || !edgeLine(above, 'lastChild')) return false;
  tr.delete($from.before() - edgeDepth(above, 'lastChild'), $from.pos);
  return true;
}

/** Moves the lists in the item at `pos` out, so that it is only its line. */
function emptyItem(tr, pos) {
  const runs = [];
  let isOnlyLists = true;
  tr.doc.nodeAt(pos).forEach((node, offset, index) => {
    if (isList(node)) runs.push({ list: pos + 1 + offset, first: 0, last: node.childCount - 1 });
    else if (index > 0) isOnlyLists = false;
  });
  if (isOnlyLists) changeRuns(tr, runs, outdentRun);
}

/** Delete at the end of a line, in a list or right above one: joins the next. */
export function joinLineBelow(tr) {
  const { $from } = tr.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.indexAfter(depth - 1) === $from.node(depth - 1).childCount) depth -= 1;
  if (!depth) return false;
  const after = $from.after(depth);
  const below = tr.doc.nodeAt(after);
  if (!itemDepth($from) && !isList(below)) return false;
  if (!edgeLine(below, 'firstChild')) return false;

  const start = after + edgeDepth(below, 'firstChild');
  const $line = tr.doc.resolve(start);
  if (inFirstLine($line)) {
    // The items under that line stay: with this line if they fit there, else
    // in place of the item that goes.
    const list = $from.node(depth);
    if (isList(below) && isList(list)) makeItem(tr, start, list.type.name);
    else if (itemDepth($line) > itemDepth($from)) emptyItem(tr, $line.before(-1));
  }
  tr.delete($from.pos, start);
  return true;
}

/** Ticks the selected to-dos, or clears them if all are ticked. */
export function toggleTodos(tr) {
  const { $from } = tr.selection;
  let todos = selectedLines(tr.doc, tr.selection)
    .map(pos => tr.doc.resolve(pos))
    .filter($line => inFirstLine($line) && $line.node(-1).type.name === 'taskItem')
    .map($line => $line.before(-1));
  for (let depth = $from.depth; depth > 0 && !todos.length; depth -= 1) {
    if ($from.node(depth).type.name === 'taskItem') todos = [$from.before(depth)];
  }
  const checked = todos.some(pos => !tr.doc.nodeAt(pos).attrs.checked);
  todos.forEach(pos => tr.setNodeAttribute(pos, 'checked', checked));
  return todos.length > 0;
}
