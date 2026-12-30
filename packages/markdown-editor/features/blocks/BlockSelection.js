import { Fragment, Slice } from '@tiptap/pm/model';
import {
  Selection, SelectionRange, TextSelection,
} from '@tiptap/pm/state';
import {
  blockAround, blocksBetween, isBlock, ownText, rangesOf, standalone,
} from './structure';
import { insertBlocks, removeRanges } from './transform';

/** The block starting at `pos`, or null. */
function startsBlock(doc, pos) {
  if (pos < 0 || pos > doc.content.size) return null;
  const { nodeAfter } = doc.resolve(pos);
  return nodeAfter && isBlock(nodeAfter) ? nodeAfter : null;
}

/** A place in the document that survives edits, as history needs it. */
class Bookmark {
  constructor(anchor, head, caret) {
    Object.assign(this, { anchor, head, caret });
  }

  map(mapping) {
    return new Bookmark(
      mapping.map(this.anchor),
      mapping.map(this.head),
      this.caret === null ? null : mapping.map(this.caret),
    );
  }

  resolve(doc) {
    return BlockSelection.create(doc, this.anchor, this.head, this.caret);
  }
}

/**
 * Whole blocks, selected as such. Goes from the block at `anchorPos` to the
 * one at `headPos`; when those are at different depths, the blocks holding
 * them are what is selected (`blocks`). `caret` is where the cursor was in the
 * text, for going back to it.
 *
 * Items of a list and the paragraph after it are different parts of the
 * document, so there can be several `ranges`; `from` and `to` are only the
 * first one's.
 */
export class BlockSelection extends Selection {
  constructor(doc, anchorPos, headPos, caret = null) {
    const { blocks } = blocksBetween(doc, anchorPos, headPos);
    const start = doc.resolve(blocks[0].pos);
    const end = doc.resolve(blocks[blocks.length - 1].end);
    const forward = headPos >= anchorPos;
    super(forward ? start : end, forward ? end : start, rangesOf(blocks)
      .map(({ from, to }) => new SelectionRange(doc.resolve(from), doc.resolve(to))));
    this.blocks = blocks;
    this.anchorPos = anchorPos;
    this.headPos = headPos;
    this.caret = caret;
  }

  /** The same, falling back to the text nearby when there is no block there. */
  static create(doc, anchorPos, headPos = anchorPos, caret = null) {
    return startsBlock(doc, anchorPos) && startsBlock(doc, headPos)
      ? new BlockSelection(doc, anchorPos, headPos, caret)
      : Selection.near(doc.resolve(Math.max(0, Math.min(anchorPos, doc.content.size))));
  }

  /** The blocks `selection` is in. */
  static around(selection) {
    if (selection instanceof BlockSelection) return selection;
    const { doc } = selection.$anchor;
    const at = pos => blockAround(doc, pos).pos;
    const caret = selection instanceof TextSelection ? selection.head : null;
    return new BlockSelection(doc, at(selection.anchor), at(selection.head), caret);
  }

  map(doc, mapping) {
    const follow = (pos) => {
      const node = startsBlock(this.$anchor.doc, pos);
      const mapped = mapping.mapResult(pos);
      // A block that only changes type loses its opening, but not its inside.
      const gone = node.isLeaf ? mapped.deletedAfter : mapping.mapResult(pos + 1).deleted;
      return gone ? null : mapped.pos;
    };
    const anchor = follow(this.anchorPos);
    const head = follow(this.headPos);
    if (anchor === null && head === null) {
      return Selection.near(doc.resolve(mapping.map(this.anchorPos)));
    }
    return BlockSelection.create(
      doc,
      anchor === null ? head : anchor,
      head === null ? anchor : head,
      this.caret === null ? null : mapping.map(this.caret),
    );
  }

  eq(other) {
    return other instanceof BlockSelection
      && other.anchorPos === this.anchorPos && other.headPos === this.headPos;
  }

  content() {
    return new Slice(Fragment.from(standalone(this.$anchor.doc, this.blocks)), 0, 0);
  }

  /** Pasting over selected blocks adds below them. Only deleting removes. */
  replace(tr, slice = Slice.empty) {
    if (!slice.size) {
      const done = tr.steps.length;
      removeRanges(tr, this.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos })));
      const at = tr.doc.resolve(tr.mapping.slice(done).map(this.from, -1));
      tr.setSelection(Selection.findFrom(at, -1, true) || Selection.near(at));
      return;
    }
    const nodes = [];
    slice.content.forEach(node => nodes.push(node));
    this.addBelow(tr, nodes, slice);
  }

  replaceWith(tr, node) {
    this.addBelow(tr, [node], new Slice(Fragment.from(node), 0, 0));
  }

  addBelow(tr, nodes, slice) {
    const { paragraph } = tr.doc.type.schema.nodes;
    const blocks = nodes.some(node => node.isInline) ? [paragraph.create(null, nodes)] : nodes;
    const { end } = this.blocks[this.blocks.length - 1];
    const before = tr.steps.length;
    const now = () => tr.mapping.slice(before).map(end);
    if (!insertBlocks(tr, end, blocks)) tr.replaceRange(now(), now(), slice);
    tr.setSelection(Selection.near(tr.doc.resolve(now()), -1));
  }

  toJSON() {
    return {
      type: 'rnBlocks', anchor: this.anchorPos, head: this.headPos, caret: this.caret,
    };
  }

  static fromJSON(doc, json) {
    return BlockSelection.create(doc, json.anchor, json.head, json.caret);
  }

  getBookmark() {
    return new Bookmark(this.anchorPos, this.headPos, this.caret);
  }
}

BlockSelection.prototype.visible = false;
Selection.jsonID('rnBlocks', BlockSelection);

/** Back to the text: where the cursor was, or the end of the last block. */
export function textSelectionIn(selection) {
  const { $anchor: { doc }, caret, blocks } = selection;
  if (caret !== null && caret <= doc.content.size && doc.resolve(caret).parent.inlineContent) {
    return TextSelection.create(doc, caret);
  }
  const block = blocks[blocks.length - 1];
  const text = ownText(block);
  if (text) return TextSelection.create(doc, text.to);
  // A table: its first cell. A picture has nothing of the kind.
  const found = Selection.findFrom(doc.resolve(block.pos + 1), 1, true);
  return !block.node.isLeaf && found && found.head < block.end ? found : null;
}
