/** Putting images and embeds in the document, and changing the selected one. */
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { canHoldBlocks } from '../../core/blocks';

/** The selected image or embed as `{ node, pos }`, or null. */
export function selectedMedia({ selection }) {
  const { node, from } = selection;
  return node && /^(image|embed)$/.test(node.type.name) ? { node, pos: from } : null;
}

/** Whether `node` may stand at `$pos` as it is. */
const accepts = ($pos, node) => $pos.parent.canReplaceWith($pos.index(), $pos.index(), node.type);

/** The first place after the textblock at `$pos` where `block` may stand. */
function placeBelow($pos, block) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const index = $pos.indexAfter(depth - 1);
    if ($pos.node(depth - 1).canReplaceWith(index, index, block.type)) return $pos.after(depth);
  }
  return $pos.doc.content.size;
}

/** An empty line gives way to `block`; otherwise it goes below the line. */
function insertBlockAt(tr, pos, block) {
  const $pos = tr.doc.resolve(pos);
  if (accepts($pos, block)) {
    tr.insert(pos, block);
    return pos;
  }
  const index = $pos.depth ? $pos.index(-1) : 0;
  const gives = $pos.parent.type.name === 'paragraph' && !$pos.parent.childCount
    && $pos.node(-1).canReplaceWith(index, index + 1, block.type);
  if (gives) {
    tr.replaceWith($pos.before(), $pos.after(), block);
    return $pos.before();
  }
  const below = placeBelow($pos, block);
  tr.insert(below, block);
  return below;
}

/** Puts `node`, an image or an embed, at `pos`. Returns where it ended up. */
export function insertMedia(tr, pos, node) {
  if (!node.isInline) return insertBlockAt(tr, pos, node);
  if (accepts(tr.doc.resolve(pos), node)) {
    tr.insert(pos, node);
    return pos;
  }
  const { paragraph } = tr.doc.type.schema.nodes;
  return insertBlockAt(tr, pos, paragraph.create(null, node)) + 1;
}

/** Where pictures from files go: an empty line, a table cell, or a new line. */
export function placeForPictures({ doc, schema }, pos) {
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return pos;
  const inLine = accepts($pos, schema.nodes.image.create());
  if (inLine && (!$pos.parent.childCount || !canHoldBlocks($pos))) return pos;
  return placeBelow($pos, schema.nodes.paragraph.create());
}

/** Puts pictures at a place from `placeForPictures`, each on a line of its own. */
export function insertPictures(tr, pos, pictures) {
  const { schema } = tr.doc.type;
  let at = placeForPictures({ doc: tr.doc, schema }, pos);
  if (tr.doc.resolve(at).parent.isTextblock && !canHoldBlocks(tr.doc.resolve(at))) {
    pictures.forEach((picture, i) => {
      tr.insert(at, i ? [schema.text(' '), picture] : picture);
      at += i ? 2 : 1;
    });
    return;
  }
  pictures.forEach((picture) => {
    const $at = tr.doc.resolve(at);
    if ($at.parent.isTextblock) {
      tr.insert(at, picture);
      at = tr.doc.resolve(at).after();
    } else {
      const line = schema.nodes.paragraph.create(null, picture);
      tr.insert(at, line);
      at += line.nodeSize;
    }
  });
}

/**
 * Moves a dragged picture to `target`. One that had a line for itself takes
 * the line along, where the editor's own way leaves an empty one behind.
 * False when that is not needed.
 */
export function moveLonePicture(view, { node, $from }, target) {
  const { parent } = $from;
  if (node.type.name !== 'image' || parent.type.name !== 'paragraph' || parent.childCount > 1) return false;
  if (target > $from.before() && target < $from.after()) return true;
  const tr = closeHistory(view.state.tr).deleteRange($from.before(), $from.after());
  const at = insertMedia(tr, tr.mapping.map(target), node);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)).setMeta('uiEvent', 'drop'));
  view.focus();
  return true;
}

/** Adds an image or embed where the cursor is and selects it. One undo step. */
export function addMedia({ state, view }, name, attributes) {
  const node = state.schema.nodes[name].create(attributes);
  const tr = closeHistory(state.tr);
  const at = insertMedia(tr, state.selection.to, node);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)).scrollIntoView());
  view.focus();
}

/** Changes the selected image or embed, which stays selected. One undo step. */
export function changeSelected({ state, view }, attributes) {
  const { node, pos } = selectedMedia(state);
  const next = node.type.create({ ...node.attrs, ...attributes }, null, node.marks);
  if (next.eq(node)) return;
  const tr = closeHistory(state.tr).replaceWith(pos, pos + node.nodeSize, next);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
}

export function removeSelected({ state, view }) {
  view.dispatch(closeHistory(state.tr).deleteSelection().scrollIntoView());
  view.focus();
}

/** Presses Enter, for whichever feature owns the line. */
const pressEnter = view => view.someProp('handleKeyDown', handle => (
  handle(view, new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 }))
));

/** Enter on a selected image or embed: a line after it, with the cursor in it. */
export function lineAfter({ state, view }) {
  const selected = selectedMedia(state);
  if (!selected) return false;
  const { node, pos } = selected;
  const { doc, schema, tr } = state;
  const after = pos + node.nodeSize;
  if (node.isInline) {
    view.dispatch(tr.setSelection(TextSelection.create(doc, after)));
    pressEnter(view);
    return true;
  }
  const $after = doc.resolve(after);
  const next = $after.nodeAfter;
  // The empty line that always ends the text is there to be used.
  const isLastLine = !!next && next.type.name === 'paragraph' && !next.childCount
    && $after.indexAfter() === $after.parent.childCount - 1;
  if (!isLastLine) tr.insert(after, schema.nodes.paragraph.create());
  view.dispatch(closeHistory(tr)
    .setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  return true;
}

/**
 * Typing with an image or embed selected goes on after it. The browser's way,
 * replacing it, costs someone a picture they have only just added.
 */
export function typeAfter(editor, text) {
  const selected = selectedMedia(editor.state);
  if (!selected) return false;
  const { $from } = editor.state.selection;
  const isAlone = !selected.node.isInline || $from.parent.childCount === 1;
  if (isAlone && canHoldBlocks($from)) lineAfter(editor);
  const { state: { tr }, view } = editor;
  const cursor = TextSelection.create(tr.doc, tr.selection.to);
  view.dispatch(tr.setSelection(cursor).insertText(text).scrollIntoView());
  return true;
}

/**
 * Backspace at the start of the line after an embed, or Delete at the end of
 * the line before it (`side` 1), selects it. A second press deletes it; doing
 * both at once takes away something big for a small key.
 */
export function selectBeside({ state, view }, side) {
  const { empty, $from } = state.selection;
  const { parent } = $from;
  const isAtEdge = $from.parentOffset === (side < 0 ? 0 : parent.content.size);
  // Other lines first become a plain one, and an empty line goes itself.
  if (!empty || !isAtEdge || parent.type.name !== 'paragraph' || !parent.childCount) return false;
  const embed = $from.node(-1).maybeChild($from.index(-1) + side);
  if (!embed || embed.type.name !== 'embed') return false;
  const pos = side < 0 ? $from.before() - embed.nodeSize : $from.after();
  view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)).scrollIntoView());
  return true;
}
