import { Extension } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { liftTarget, ReplaceAroundStep } from '@tiptap/pm/transform';
import { blockAt } from './blocks';

const isListItem = node => /^(list|task)Item$/.test(node.type.name);

/** Takes the list item at `depth` out of its list; its content stays put. */
function unwrapItem(tr, $pos, depth) {
  const list = $pos.node(depth - 1);
  const index = $pos.index(depth - 1);
  const start = $pos.before(depth);
  const end = $pos.after(depth);
  const atStart = index === 0;
  const atEnd = index === list.childCount - 1;
  // The part of the list after the item becomes a list of its own.
  const half = () => Fragment.from(list.copy(Fragment.empty));
  tr.step(new ReplaceAroundStep(
    start - (atStart ? 1 : 0),
    end + (atEnd ? 1 : 0),
    start + 1,
    end - 1,
    new Slice(
      (atStart ? Fragment.empty : half()).append(atEnd ? Fragment.empty : half()),
      atStart ? 0 : 1,
      atEnd ? 0 : 1,
    ),
    atStart ? 0 : 1,
  ));
}

/**
 * Takes the block at `pos` apart: what is in it takes its place. A first line
 * that can only be there, such as a toggle's title, becomes a paragraph. The
 * text itself is never replaced, so cursors and undo keep their places.
 */
export function unwrapBlock(tr, pos) {
  const { nodeAfter: block, parent } = tr.doc.resolve(pos);
  const end = pos + block.nodeSize;
  const line = block.firstChild;
  if (parent.type.contentMatch.matchType(line.type)) {
    return tr.step(new ReplaceAroundStep(pos, end, pos + 1, end - 1, Slice.empty, 0, true));
  }
  const lineEnd = pos + 1 + line.nodeSize;
  if (block.childCount > 1) {
    // End the block right after its first line, leaving the rest below it.
    const ending = new Slice(Fragment.from(block.copy(Fragment.empty)), 1, 0);
    tr.step(new ReplaceAroundStep(lineEnd, end, lineEnd, end - 1, ending, 1, true));
  }
  const paragraph = new Slice(Fragment.from(tr.doc.type.schema.nodes.paragraph.create()), 0, 0);
  return tr.step(
    new ReplaceAroundStep(pos, lineEnd + 1, pos + 2, lineEnd - 1, paragraph, 1, true),
  );
}

/** Where the block starts whose first line `$pos` is in: a callout, a toggle. */
function ownerOf($pos, kinds) {
  const kind = $pos.depth > 1 && blockAt($pos, kinds);
  const owner = kind && $pos.node(-1);
  return owner && !isListItem(owner) && owner.type.name !== 'blockquote'
    && kind.matches(owner, $pos.node(-2)) ? $pos.before(-1) : null;
}

/** The deepest list item or quote around `$pos` in the same block, or 0. */
function wrapperDepth($pos, kinds) {
  for (let depth = $pos.depth - 1; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (isListItem(node) || node.type.name === 'blockquote') return depth;
    if (kinds.some(kind => kind.matches(node, $pos.node(depth - 1)))) return 0;
  }
  return 0;
}

export const CoreCommands = Extension.create({
  name: 'coreCommands',

  addCommands() {
    return {
      /**
       * Makes every selected block a plain paragraph: out of its lists and
       * quotes, but not out of a callout, a toggle or a table cell it is in.
       * The first half of turning a block into something else.
       *
       * The first line of a callout or a toggle stands for all of it, so that
       * is taken apart. With `inside`, only where the line is of no use
       * otherwise: any block can start a callout, but not a toggle.
       */
      toText: ({ inside = false } = {}) => ({
        tr, state, dispatch, editor,
      }) => {
        if (!dispatch) return true;
        const { paragraph } = state.schema.nodes;
        const kinds = editor.features.blocks.filter(kind => kind.turnInto && kind.matches);
        const starts = [];
        tr.selection.ranges.forEach(({ $from, $to }) => {
          tr.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
            if (node.isTextblock) starts.push(pos + 1);
            return !node.isTextblock;
          });
        });
        const from = tr.steps.length;
        starts.forEach((start) => {
          const resolve = () => tr.doc.resolve(tr.mapping.slice(from).map(start));
          const owner = ownerOf(resolve(), kinds);
          const isTitle = owner !== null
            && !resolve().node(-1).canReplaceWith(0, 1, paragraph);
          if (owner !== null && (isTitle || !inside)) unwrapBlock(tr, owner);
          const next = () => wrapperDepth(resolve(), kinds);
          for (let depth = next(); depth; depth = next()) {
            const $pos = resolve();
            if (isListItem($pos.node(depth))) {
              unwrapItem(tr, $pos, depth);
            } else {
              const at = tr.doc.resolve($pos.before(depth + 1) + 1);
              const range = at.blockRange(at, node => node.type.name === 'blockquote');
              const target = range && liftTarget(range);
              if (target === null || target === undefined) break;
              tr.lift(range, target);
            }
          }
          const $pos = resolve();
          if ($pos.parent.type !== paragraph) tr.setBlockType($pos.pos, $pos.pos, paragraph);
        });
        return true;
      },
    };
  },
});
