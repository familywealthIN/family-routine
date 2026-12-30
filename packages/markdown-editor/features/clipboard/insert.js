/**
 * Puts what is pasted or dropped where the cursor is.
 *
 * ProseMirror's own fitting tries to keep every wrapper a slice came with, so
 * a list pasted into an item nests and a title pasted into a sentence cuts it
 * in two. Here a line joins the line, items join the list, and other blocks
 * go between what is before and after the cursor.
 */
import { Fragment, Slice } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import {
  AllSelection, NodeSelection, Selection, TextSelection,
} from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import { canHoldBlocks } from '../../core/blocks';
import { childrenOf, isItem, isList } from './pieces';

const isParagraph = node => !!node && node.type.name === 'paragraph';
const isInline = node => !!node && node.isInline;
const lastOf = nodes => nodes[nodes.length - 1];
const accepts = (type, content) => type.validContent(content);

/** Inline content cut at its line breaks. */
function linesOf(content) {
  const lines = [[]];
  content.forEach((node) => {
    if (node.type.name === 'hardBreak') lines.push([]);
    else lastOf(lines).push(node);
  });
  return lines.map(line => Fragment.from(line));
}

/** Every line of text in `nodes`, for places that hold nothing but text. */
function textLines(nodes, schema) {
  return nodes.reduce((lines, node) => {
    if (node.isTextblock && !node.type.spec.code) return lines.concat(linesOf(node.content));
    if (node.type.spec.code) {
      return lines.concat(node.textContent.split('\n')
        .map(line => Fragment.from(line ? schema.text(line) : null)));
    }
    if (node.isLeaf) {
      const { src } = node.attrs;
      return src ? lines.concat(Fragment.from(schema.text(src))) : lines;
    }
    return lines.concat(textLines(childrenOf(node), schema));
  }, []);
}

function joinLines(lines, separator) {
  return lines.reduce((all, line, index) => (
    (index ? all.addToEnd(separator) : all).append(line)
  ), Fragment.empty);
}

const asBlocks = (content, { nodes }) => (
  isInline(content.firstChild) ? [nodes.paragraph.create(null, content)] : childrenOf(content)
);

/** The caret after the pasted blocks, which end at `end`. */
function selectEnd(tr, end) {
  const $end = tr.doc.resolve(end);
  const last = $end.nodeBefore;
  if (last && !last.isLeaf) {
    const inside = Selection.findFrom($end, -1, true);
    if (inside && inside.from > end - last.nodeSize) return tr.setSelection(inside);
  }
  // Nothing can be typed in a divider or an embed, so it goes on below.
  const next = $end.nodeAfter;
  const below = next && Selection.findFrom($end, 1, true);
  if (below && below.from < end + next.nodeSize) return tr.setSelection(below);
  tr.insert(end, tr.doc.type.schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, end + 1));
}

const sizeOf = nodes => nodes.reduce((size, node) => size + node.nodeSize, 0);

/** Replaces `from`-`to`; the caret goes after `count` of the `nodes`. */
function put(tr, from, to, nodes, count = nodes.length) {
  tr.replaceWith(from, to, nodes);
  return selectEnd(tr, from + sizeOf(nodes.slice(0, count)));
}

/** Blocks in the middle of a line: its two halves go above and below them. */
function splitLine(tr, $from, pasted, { replaceEmpty }) {
  const line = $from.parent;
  const before = line.cut(0, $from.parentOffset);
  const after = line.cut($from.parentOffset);
  const [first, ...rest] = pasted;
  const nodes = [...pasted];
  if (isParagraph(first) && rest.length && !(replaceEmpty && !line.childCount)) {
    const [start, ...more] = accepts(line.type, first.content)
      ? [first.content] : linesOf(first.content);
    nodes.splice(0, 1, line.copy(before.content.append(start)),
      ...more.map(content => first.copy(content)));
  } else if (before.childCount) {
    if (!after.childCount) {
      // The line itself has not changed, so it keeps its source.
      tr.insert($from.after(), nodes);
      return selectEnd(tr, $from.after() + sizeOf(nodes));
    }
    nodes.unshift(before);
  }
  if (!after.childCount) return put(tr, $from.before(), $from.after(), nodes);

  const last = lastOf(nodes);
  if (isParagraph(lastOf(pasted)) && nodes.length > 1) {
    nodes[nodes.length - 1] = last.copy(last.content.append(after.content));
    tr.replaceWith($from.before(), $from.after(), nodes);
    const caret = $from.before() + sizeOf(nodes) - 1 - after.content.size;
    return tr.setSelection(TextSelection.create(tr.doc, caret));
  }
  return put(tr, $from.before(), $from.after(), [...nodes, after], nodes.length);
}

/** `list`'s items as items of `target`, or null when they are not its kind. */
function itemsFor(target, list) {
  const from = list.type.name;
  const to = target.type.name;
  if (from === 'taskList' && to !== 'taskList') return null;
  const items = childrenOf(list);
  if (to !== 'taskList' || from === to) return items;
  const { paragraph, taskItem } = list.type.schema.nodes;
  return items.map(item => taskItem.create(null, isParagraph(item.firstChild)
    ? item.content
    : Fragment.from(paragraph.create()).append(item.content)));
}

/** Blocks at the text of a list item: the list is cut there, or goes on. */
function splitList(tr, $from, pasted) {
  const list = $from.node(-2);
  const item = $from.node(-1);
  const line = $from.parent;
  const index = $from.index(-2);
  const nested = childrenOf(item).slice(1);
  const above = childrenOf(list).slice(0, index);
  const below = childrenOf(list).slice(index + 1);
  const after = line.cut($from.parentOffset);

  if (!line.childCount) {
    // What was below the empty text goes with the last of what replaces it.
    if (nested.length) below.unshift(...(isList(nested[0]) && itemsFor(list, nested[0]))
      || [item.copy(Fragment.from([line, ...nested]))]);
  } else if (!after.childCount) {
    above.push(item);
  } else {
    above.push(item.copy(Fragment.from(line.cut(0, $from.parentOffset))));
    below.unshift(item.copy(Fragment.from([after, ...nested])));
  }

  const blocks = [...pasted];
  const continues = isList(blocks[0]) && itemsFor(list, blocks[0]);
  if (continues) above.push(...continues);
  if (continues) blocks.shift();
  if (continues && !blocks.length) {
    tr.replaceWith($from.start(-2), $from.end(-2), [...above, ...below]);
    return selectEnd(tr, $from.start(-2) + sizeOf(above));
  }
  const ends = blocks.length > 0 && below.length && isList(lastOf(blocks))
    && itemsFor(list, lastOf(blocks));
  const first = above.length ? [list.copy(Fragment.from(above))] : [];
  if (ends) {
    blocks.pop();
    const lead = [...first, ...blocks];
    tr.replaceWith($from.before(-2), $from.after(-2), [...lead,
      list.copy(Fragment.from([...ends, ...below]))]);
    return selectEnd(tr, $from.before(-2) + sizeOf(lead) + 1 + sizeOf(ends));
  }
  const { start } = list.attrs;
  const attrs = start === undefined ? list.attrs : { ...list.attrs, start: start + above.length };
  const last = below.length ? [list.type.create(attrs, below)] : [];
  const lead = [...first, ...blocks];
  return put(tr, $from.before(-2), $from.after(-2), [...lead, ...last], lead.length);
}

/** Blocks at a line there can be only one of: the title of a toggle. */
function belowTitle(tr, $from, pasted) {
  const [first, ...rest] = pasted;
  let blocks = pasted;
  let end = $from.end();
  if (isParagraph(first)) {
    const [start, ...more] = linesOf(first.content);
    tr.insert($from.pos, start);
    end += start.size;
    blocks = [...more.map(content => first.copy(content)), ...rest];
    if (!blocks.length) {
      return tr.setSelection(TextSelection.create(tr.doc, $from.pos + start.size));
    }
  }
  // What goes into a closed toggle would be gone from sight.
  const at = $from.node(-1).attrs.open === false
    ? end + ($from.after(-1) - $from.end()) : end + 1;
  tr.insert(at, blocks);
  return selectEnd(tr, at + sizeOf(blocks));
}

/** Everything at a cursor in text. */
function insertAtCursor(tr, content, options) {
  const { $from } = tr.selection;
  const { schema } = tr.doc.type;
  const line = $from.parent;
  const insertInline = (inline) => {
    tr.replaceWith($from.pos, $from.pos, inline);
    return tr.setSelection(TextSelection.create(tr.doc, $from.pos + inline.size));
  };

  const blocks = asBlocks(content, schema);
  if (line.type.spec.code) {
    const text = joinLines(textLines(blocks, schema), schema.text('\n')).textBetween(0, Infinity);
    return insertInline(Fragment.from(text ? schema.text(text) : null));
  }
  if (!canHoldBlocks($from)) {
    const lineBreak = schema.nodes.hardBreak.create();
    const separator = accepts(line.type, Fragment.from(lineBreak)) ? lineBreak : schema.text(' ');
    return insertInline(joinLines(textLines(blocks, schema)
      .filter((each, index, lines) => each.size || lines.length === 1), separator));
  }

  const [only] = blocks;
  const inItem = isItem($from.node(-1)) && $from.index(-1) === 0;
  const canBecome = !line.childCount && !inItem && (isParagraph(line) || options.replaceEmpty);
  const isLine = blocks.length === 1
    && (isParagraph(only) || (only.type.name === 'heading' && !canBecome));
  if (isLine && accepts(line.type, only.content)) return insertInline(only.content);
  const pasted = isLine
    ? linesOf(only.content).map(each => schema.nodes.paragraph.create(null, each)) : blocks;

  if (!line.type.isInGroup('block')) return belowTitle(tr, $from, pasted);
  if (inItem && !isParagraph(pasted[0]) && (!line.childCount || isList(pasted[0]))) {
    return splitList(tr, $from, pasted);
  }
  return splitLine(tr, $from, pasted, options);
}

/** Adds the steps that insert `slice` at the selection of `tr`. */
export function insertSlice(tr, slice) {
  const { selection } = tr;
  const { schema } = tr.doc.type;
  const { content } = slice;
  if (selection instanceof AllSelection) {
    return put(tr, 0, tr.doc.content.size, asBlocks(content, schema));
  }
  if (selection instanceof NodeSelection && selection.node.isBlock) {
    return put(tr, selection.from, selection.to, asBlocks(content, schema));
  }
  if (selection instanceof TextSelection || selection instanceof NodeSelection) {
    // Text over several blocks: the line that is left is nobody's any more.
    const replaceEmpty = !selection.$from.sameParent(selection.$to);
    if (!selection.empty) tr.deleteSelection();
    if (tr.selection.$from.parent.isTextblock) {
      return insertAtCursor(tr, content, { replaceEmpty });
    }
  }
  if (tr.selection.empty && !tr.selection.$from.parent.isTextblock) {
    return put(tr, tr.selection.from, tr.selection.from, asBlocks(content, schema));
  }
  // Selected blocks and cells know themselves what becomes of them.
  return tr.replaceSelection(slice);
}

/** One step to undo. `uiEvent` tells others not to take it for typing. */
function dispatch(view, tr, uiEvent) {
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', uiEvent));
  // What is typed next is not part of the paste.
  view.dispatch(closeHistory(view.state.tr));
}

/** Replaces the selection with what was pasted. */
export function insert(view, slice) {
  dispatch(view, insertSlice(closeHistory(view.state.tr), slice), 'paste');
}

/** Inserts `slice` where it was dropped. */
export function insertAt(view, pos, slice) {
  const tr = closeHistory(view.state.tr);
  if (tr.doc.resolve(pos).parent.isTextblock) {
    insertSlice(tr.setSelection(TextSelection.create(tr.doc, pos)), slice);
  } else {
    const blocks = asBlocks(slice.content, tr.doc.type.schema);
    const at = dropPoint(tr.doc, pos, new Slice(Fragment.from(blocks), 0, 0));
    put(tr, at === null ? pos : at, at === null ? pos : at, blocks);
  }
  dispatch(view, tr, 'drop');
}
