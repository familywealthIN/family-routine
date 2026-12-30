/** What the menu does that takes more than a transaction: kinds and copying. */
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { blockAt } from '../../core/blocks';
import { BlockSelection } from './BlockSelection';
import { isItem, ownText, standalone } from './structure';

/** The kind of `block` among the block kinds, or null. */
export function kindOf(doc, { node, pos }, kinds) {
  const { parent } = doc.resolve(pos);
  const text = ownText({ node, pos });
  return kinds.find(kind => kind.matches && kind.matches(node, parent))
    || (text && blockAt(doc.resolve(text.from), kinds)) || null;
}

/** The kind all the selected blocks have in common, or null. */
export function commonKind(state, kinds) {
  const { doc } = state;
  const [first, ...others] = BlockSelection.around(state.selection).blocks
    .map(block => kindOf(doc, block, kinds));
  return others.every(kind => kind === first) ? first : null;
}

/** The text that turns with `block`: a quote's is all of it, an item's its line. */
function turningText(block) {
  const text = ownText(block);
  if (!text || isItem(block.node) || block.node.isTextblock) return text;
  let to = text.to;
  block.node.descendants((node, pos) => {
    if (node.isTextblock) to = block.pos + 1 + pos + 1 + node.content.size;
  });
  return { from: text.from, to };
}

const turningTexts = selection => BlockSelection.around(selection).blocks
  .map(turningText).filter(Boolean);

/** Tables, pictures and lines have no text to turn into anything. */
export const canTurn = state => turningTexts(state.selection).length > 0;

/** Turns the selected blocks into `kind`; they stay selected. One undo step. */
export function turnBlocksInto(editor, kind) {
  const { selection } = editor.state;
  const texts = turningTexts(selection);
  if (!texts.length) return false;
  const { caret } = BlockSelection.around(selection);
  const chain = editor.chain().focus().command(({ tr }) => {
    closeHistory(tr).setSelection(
      TextSelection.create(tr.doc, texts[0].from, texts[texts.length - 1].to),
    );
    return true;
  }).toText();
  return kind.command(chain, editor).command(({ tr }) => {
    const { anchorPos, headPos } = BlockSelection.around(tr.selection);
    const kept = caret === null ? null : tr.mapping.map(caret);
    tr.setSelection(BlockSelection.create(tr.doc, anchorPos, headPos, kept));
    return true;
  }).scrollIntoView().run();
}

/** The selected blocks as markdown, written as they are in the note. */
export function toMarkdown(editor) {
  const { doc, selection } = editor.state;
  const nodes = standalone(doc, BlockSelection.around(selection).blocks);
  return editor.markdown.serialize(doc.type.create(null, nodes)).replace(/\n+$/, '');
}

/** Resolves once `text` is on the clipboard; rejects if the browser refuses. */
export function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  // No clipboard API without https, which is how a phone opens a dev server.
  const field = document.createElement('textarea');
  field.value = text;
  field.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(field);
  field.select();
  const done = document.execCommand('copy');
  field.remove();
  return done ? Promise.resolve() : Promise.reject(new Error('Copying is not allowed here'));
}
