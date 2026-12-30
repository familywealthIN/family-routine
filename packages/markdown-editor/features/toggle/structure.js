/** Questions about toggles, and the edits everything else is made of. */
import { Fragment, Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep } from '@tiptap/pm/transform';

export const isToggle = node => !!node && node.type.name === 'toggle';
export const isTitle = node => !!node && node.type.name === 'toggleTitle';

/** Text a title can take in: not code, and not a line that is one already. */
export const isWriting = node => !!node && node.isTextblock && !node.type.spec.code
  && !isTitle(node);

/** The depth of the outermost closed toggle that hides `$pos`, or 0. */
export function hiddenDepth($pos) {
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    const node = $pos.node(depth);
    if (isToggle(node) && !node.attrs.open && $pos.index(depth) > 0) return depth;
  }
  return 0;
}

/** Where the title of the toggle at `pos` ends. */
export const titleEnd = (doc, pos) => pos + doc.nodeAt(pos).firstChild.nodeSize;

/** Text as it can stand in a title, which is one line. */
function oneLine(tr, content) {
  let line = Fragment.empty;
  content.forEach((node) => {
    line = line.append(Fragment.from(
      node.type.name === 'hardBreak' ? tr.doc.type.schema.text(' ', node.marks) : node,
    ));
  });
  return line;
}

/** Moves the text of the block at `pos` to the end of the title before it. */
export function joinToTitle(tr, end, pos) {
  const block = tr.doc.nodeAt(pos);
  tr.delete(pos, pos + block.nodeSize);
  tr.insert(end, oneLine(tr, block.content));
  return tr.setSelection(TextSelection.create(tr.doc, end));
}

/** Splits the textblock at `pos` at its first line break, if it has one. */
function splitFirstLine(tr, pos) {
  let at = null;
  tr.doc.nodeAt(pos).forEach((node, offset) => {
    if (at === null && node.type.name === 'hardBreak') at = pos + 1 + offset;
  });
  if (at !== null) tr.delete(at, at + 1).split(at);
}

/**
 * Makes the blocks around the selection a toggle: the first line is the title,
 * the rest goes inside. The text stays where it is rather than being replaced,
 * so the cursor does too. False, and nothing done, where a toggle has no place.
 */
export function makeToggle(tr, { open = true } = {}) {
  const { toggle, toggleTitle } = tr.doc.type.schema.nodes;
  const range = tr.selection.$from.blockRange(tr.selection.$to);
  if (!range || !isWriting(range.parent.child(range.startIndex))
    || !range.parent.canReplaceWith(range.startIndex, range.endIndex, toggle)) return false;

  const { start } = range;
  const steps = tr.steps.length;
  splitFirstLine(tr, start);
  const end = tr.mapping.slice(steps).map(range.end);
  const lineEnd = start + tr.doc.nodeAt(start).nodeSize;
  const around = toggle.create({ open }, toggleTitle.create());
  tr.step(new ReplaceAroundStep(
    start, lineEnd, start + 1, lineEnd - 1, new Slice(Fragment.from(around), 0, 0), 2, true,
  ));
  if (end > lineEnd) {
    // Move the end of the toggle to below the last block.
    const ending = new Slice(Fragment.from(toggle.create({ open })), 1, 0);
    tr.step(new ReplaceAroundStep(lineEnd + 1, end + 2, lineEnd + 2, end + 2, ending, 0, true));
  }
  return true;
}
