/**
 * What can be done to whole blocks, as plain ProseMirror commands: each takes
 * `(state, dispatch)` and returns whether it applies. They act on the selected
 * blocks or, with a text selection, on the blocks it is in, and are one undo
 * step each.
 */
import {
  AllSelection, NodeSelection, Selection, TextSelection,
} from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { BlockSelection, textSelectionIn } from './BlockSelection';
import { insertBlocks, removeRanges } from './transform';
import {
  blockAround, blocksBetween, childBlocks, isItem, ownText, rangesOf, standalone, trail,
} from './structure';

const holds = (block, pos) => block.pos <= pos && pos < block.end;

/** `selection`, of `blocks`, on the same blocks now that they are at `starts`. */
function follow(doc, selection, { blocks, anchorPos, headPos }, starts) {
  const now = (pos) => {
    const index = blocks.findIndex(block => holds(block, pos));
    return index < 0 ? null : starts[index] + pos - blocks[index].pos;
  };
  if (selection instanceof TextSelection) {
    return TextSelection.create(doc, now(selection.anchor), now(selection.head));
  }
  if (selection instanceof NodeSelection) return NodeSelection.create(doc, now(selection.from));
  const caret = selection instanceof BlockSelection ? selection.caret : null;
  return BlockSelection.create(
    doc, now(anchorPos), now(headPos), caret === null ? null : now(caret),
  );
}

/** Selects the block around `pos`, up to and including the one around `head`. */
export const selectBlock = (pos, head = pos) => (state, dispatch) => {
  const from = blockAround(state.doc, pos);
  const to = blockAround(state.doc, head);
  if (!from || !to) return false;
  if (dispatch) {
    const { selection } = state;
    const caret = selection instanceof TextSelection && holds(from, selection.head)
      ? selection.head : null;
    dispatch(state.tr.setSelection(new BlockSelection(state.doc, from.pos, to.pos, caret)));
  }
  return true;
};

/** Selects the blocks the cursor or the selected text is in. */
export const selectBlocks = (state, dispatch) => {
  if (state.selection instanceof BlockSelection) return false;
  if (dispatch) dispatch(state.tr.setSelection(BlockSelection.around(state.selection)));
  return true;
};

/**
 * Selects the block around `pos` to do something to it. When it is one of
 * several that are selected, in whichever way, all of them stay so.
 */
export const selectForMenu = pos => (state, dispatch) => {
  const { selection } = state;
  const { blocks } = BlockSelection.around(selection);
  if (!blocks.some(block => holds(block, pos))
    || (blocks.length === 1 && blocks[0].pos !== blockAround(state.doc, pos).pos)) {
    return selectBlock(pos)(state, dispatch);
  }
  if (selection instanceof BlockSelection) return true;
  return selectBlocks(state, dispatch);
};

/** From selected blocks back to a cursor in the text. */
export const editText = (state, dispatch) => {
  const text = state.selection instanceof BlockSelection ? textSelectionIn(state.selection) : null;
  if (text && dispatch) dispatch(state.tr.setSelection(text));
  return !!text;
};

/** The block a person sees after (1) or before (-1) `block`, nested ones too. */
function nextSeen(doc, block, direction, isSeen) {
  const path = trail(doc, block.pos);
  const inside = ({ node, pos }) => childBlocks(node, pos).filter(({ pos: at }) => isSeen(at));
  if (direction > 0) {
    const [child] = inside(block);
    if (child) return child;
    while (path.length) {
      const { siblings, index } = path.pop();
      if (siblings[index + 1]) return siblings[index + 1];
    }
    return null;
  }
  const { siblings, index } = path.pop();
  if (!index) return path.pop() || null;
  let found = siblings[index - 1];
  for (let blocks = inside(found); blocks.length; blocks = inside(found)) {
    found = blocks[blocks.length - 1];
  }
  return found;
}

/**
 * Moves the block selection to the next block (1) or the previous one (-1).
 * `isSeen(pos)` tells whether the block there shows: not in a closed toggle.
 */
export const selectNext = (direction, isSeen = () => true) => (state, dispatch) => {
  const { selection, doc } = state;
  if (!(selection instanceof BlockSelection)) return false;
  const { blocks } = selection;
  const next = nextSeen(doc, direction > 0 ? blocks[blocks.length - 1] : blocks[0], direction, isSeen);
  if (!next && blocks.length === 1) return false;
  if (dispatch) {
    const { pos } = next || blocks[direction > 0 ? blocks.length - 1 : 0];
    dispatch(state.tr.setSelection(new BlockSelection(doc, pos, pos)).scrollIntoView());
  }
  return true;
};

/** The block beside `block`, or beside what holds it when it is at the edge. */
function beside(doc, block, direction) {
  const path = trail(doc, block.pos);
  const { siblings, index } = path.pop();
  if (siblings[index + direction]) return siblings[index + direction];
  const owner = path.pop();
  return owner && direction > 0 ? beside(doc, owner, direction) : owner || null;
}

/** Shift and an arrow: one block more, or one less on the way back. */
export const extendSelection = direction => (state, dispatch) => {
  const { selection, doc } = state;
  if (!(selection instanceof BlockSelection)) return false;
  const { anchorPos, headPos, blocks } = selection;
  const current = blocks.find(block => holds(block, headPos));
  const isShrinking = (headPos - anchorPos) * direction < 0;
  let next = isShrinking && holds(current, anchorPos) ? current : beside(doc, current, direction);
  if (!next) return false;
  // Back to where it began, which may be deeper than the block next to it.
  if (isShrinking && holds(next, anchorPos)) next = { pos: anchorPos };
  if (dispatch) {
    dispatch(state.tr
      .setSelection(new BlockSelection(doc, anchorPos, next.pos, selection.caret))
      .scrollIntoView());
  }
  return true;
};

/** The text of the block first; then, or when there is none, everything. */
export const selectAll = (state, dispatch) => {
  const { selection, doc, tr } = state;
  const { $from, $to } = selection;
  const isText = selection instanceof TextSelection;
  const isWhole = isText && $from.pos <= $from.start() && $to.pos >= $from.end();
  if (selection instanceof BlockSelection) {
    const blocks = childBlocks(doc);
    tr.setSelection(new BlockSelection(doc, blocks[0].pos, blocks[blocks.length - 1].pos));
  } else if (isText && !isWhole && $from.sameParent($to)) {
    tr.setSelection(TextSelection.create(doc, $from.start(), $from.end()));
  } else {
    tr.setSelection(new AllSelection(doc));
  }
  if (dispatch) dispatch(tr);
  return true;
};

/** Moves the blocks to `pos`, a place between two blocks or at the edge of one. */
export const moveBlocksTo = pos => (state, dispatch) => {
  const { selection, doc, tr } = state;
  const picked = BlockSelection.around(selection);
  const { blocks } = picked;
  if (blocks.some(block => block.pos < pos && pos < block.end)) return false;

  const starts = insertBlocks(tr, pos, standalone(doc, blocks));
  if (!starts) return false;
  const added = tr.steps.length;
  removeRanges(tr, rangesOf(blocks).map(({ from, to }) => ({
    from: tr.mapping.map(from, 1), to: tr.mapping.map(to, -1),
  })));
  if (tr.doc.eq(doc)) return false;

  if (dispatch) {
    const removed = tr.mapping.slice(added);
    tr.setSelection(follow(tr.doc, selection, picked, starts.map(start => removed.map(start))));
    dispatch(closeHistory(tr).scrollIntoView());
  }
  return true;
};

/** Past the block beside them; at the edge of what holds them, out of it. */
const moveBy = direction => (state, dispatch) => {
  const { anchorPos, headPos } = BlockSelection.around(state.selection);
  const {
    siblings, first, last, owner,
  } = blocksBetween(state.doc, anchorPos, headPos);
  const past = (direction < 0 ? siblings[first - 1] : siblings[last + 1]) || owner;
  return !!past && moveBlocksTo(direction < 0 ? past.pos : past.end)(state, dispatch);
};

export const moveUp = moveBy(-1);
export const moveDown = moveBy(1);

/** A copy right below, which is then what is selected. */
export const duplicateBlocks = (state, dispatch) => {
  const { selection, doc, tr } = state;
  const picked = BlockSelection.around(selection);
  const { blocks } = picked;
  const starts = insertBlocks(tr, blocks[blocks.length - 1].end, standalone(doc, blocks));
  if (starts && dispatch) {
    tr.setSelection(follow(tr.doc, selection, picked, starts));
    dispatch(closeHistory(tr).scrollIntoView());
  }
  return !!starts;
};

/** Removes the blocks and leaves the cursor at the end of the text above. */
export const deleteBlocks = (state, dispatch) => {
  if (dispatch) {
    const { tr, selection } = state;
    const { blocks } = BlockSelection.around(selection);
    removeRanges(tr, rangesOf(blocks));
    const $pos = tr.doc.resolve(tr.mapping.map(blocks[0].pos, -1));
    tr.setSelection(Selection.findFrom($pos, -1, true) || Selection.near($pos));
    dispatch(closeHistory(tr).scrollIntoView());
  }
  return true;
};

function isEmptyLine(block) {
  const { node } = block;
  const text = ownText(block);
  return !!text && text.from === text.to
    && (node.type.name === 'paragraph' || (isItem(node) && node.childCount === 1));
}

/**
 * An empty line below the block at `pos`, or above it, with the cursor in it.
 * In a list that is an item. A block that is an empty line already is used.
 */
export const addLine = (pos, { above = false } = {}) => (state, dispatch) => {
  const block = blockAround(state.doc, pos);
  if (!block) return false;
  const { tr, doc, schema } = state;
  let at = block.pos;
  if (!isEmptyLine(block)) {
    const paragraph = schema.nodes.paragraph.create();
    const line = isItem(block.node)
      ? doc.resolve(block.pos).parent.type.create(null, block.node.type.create(null, paragraph))
      : paragraph;
    const starts = insertBlocks(tr, above ? block.pos : block.end, [line]);
    if (!starts) return false;
    [at] = starts;
    closeHistory(tr);
  }
  if (dispatch) dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView());
  return true;
};
