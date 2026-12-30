/**
 * What copying, cutting and dragging out of the editor puts on the clipboard:
 * the markdown as text, and plain HTML that other apps understand. The HTML
 * carries ProseMirror's own mark, so nothing is lost between our editors.
 */
import { Extension } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { blocksToWrite, trim } from './pieces';
import { createClipboardSerializer } from './sharedHtml';

/** Whether the selection takes in all of the wrapper `level` levels down. */
const wholeness = ({ $from, $to }) => level => (
  level <= $from.depth && level <= $to.depth && $from.node(level) === $to.node(level)
    && $from.pos - ($from.depth - level) === $from.start(level)
    && $to.pos + ($to.depth - level) === $to.end(level)
);

const isCode = node => node.marks.some(mark => mark.type.name === 'code');
const isSpace = node => node.type.name === 'hardBreak' || (node.isText && !node.text.trim());

/** Part of a line as markdown. The spaces around it, which it would lose, stay. */
function writeInline(editor, content) {
  const { schema } = editor;
  const nodes = [];
  content.forEach(node => nodes.push(node));
  const text = content.textBetween(0, content.size, '\n', node => (
    node.type.name === 'hardBreak' ? '\n' : '\uFFFC'
  ));
  // A command copied out of a sentence is for a terminal, without backticks.
  if (nodes.every(node => isSpace(node) || isCode(node))) return text;
  let first = 0;
  let last = nodes.length;
  while (first < last && isSpace(nodes[first])) first += 1;
  while (last > first && isSpace(nodes[last - 1])) last -= 1;
  const markdown = editor.markdown.serializeBlock(
    schema.nodes.paragraph.create(null, Fragment.from(nodes.slice(first, last))),
  );
  return /^\s*/.exec(text)[0] + markdown + /\s*$/.exec(text)[0];
}

/** `slice`, trimmed, as markdown. */
export function writeSlice(editor, slice) {
  const { schema } = editor;
  const { content } = slice;
  const { firstChild } = content;
  if (!firstChild) return '';
  if (firstChild.isInline) return writeInline(editor, content);
  // Lines out of the middle of a code block, and headings selected as text.
  if (content.childCount === 1 && slice.openStart && firstChild.isTextblock) {
    return firstChild.type.spec.code ? firstChild.textContent : writeInline(editor, firstChild.content);
  }
  // One cell of a table is a piece of text, not a table.
  if (content.childCount === 1 && firstChild.type.spec.tableRole === 'row'
    && firstChild.childCount === 1) {
    return writeInline(editor, firstChild.firstChild.firstChild.content);
  }
  const doc = schema.topNodeType.create(null, blocksToWrite(schema, slice));
  return editor.markdown.serialize(doc).replace(/^\n+|\n+$/g, '');
}

export const CopyText = Extension.create({
  name: 'copyText',
  // Before Tiptap's own writer of plain text, which is at 100.
  priority: 150,

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        props: {
          transformCopied: (slice, view) => (
            trim(editor.schema, slice, wholeness(view.state.selection))
          ),
          clipboardTextSerializer: slice => writeSlice(editor, slice),
          clipboardSerializer: createClipboardSerializer(editor.schema),
        },
      }),
    ];
  },
});
