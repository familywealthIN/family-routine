/** What images and embeds need from the editor itself: keys, paste and drop. */
import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import { canHoldBlocks } from '../../core/blocks';
import {
  insertMedia, lineAfter, moveLonePicture, selectBeside, typeAfter,
} from './actions';
import { embedOfferPlugin, offerEmbed } from './embedOffer';
import { isPictureFile } from './pictureAddress';
import { embedAttributes, readEmbedCode, toEmbedSrc } from './shareLinks';
import { addFiles, isPicture, uploadsPlugin } from './uploads';

/** Whether anything in `slice` can be seen: text, a picture, a line. */
function hasContent(slice) {
  let found = false;
  slice.content.descendants((node) => {
    if (node.isText ? node.text.trim() : node.isLeaf && node.type.name !== 'hardBreak') found = true;
    return !found;
  });
  return found;
}

/**
 * The files in `data`, unless it has the same thing in a better form. A
 * spreadsheet and a browser both add a picture of what they copy.
 */
function filesIn(data, slice) {
  const files = Array.from((data && data.files) || []);
  return files.length && !hasContent(slice) ? files : [];
}

const isMedia = node => /^(image|embed)$/.test(node.type.name);

function onEmptyLine({ selection }) {
  const { empty, $from } = selection;
  return empty && $from.parent.type.name === 'paragraph' && !$from.parent.childCount;
}

/** Puts `text` on the empty line, as a paste of its own. */
function pasteText(view, text, change = tr => tr) {
  const { tr, selection } = view.state;
  view.dispatch(change(closeHistory(tr).insertText(text, selection.from))
    .scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
}

/** An image for an address on an empty line. One undo gives the link back. */
function pastePicture(view, address) {
  const { from } = view.state.selection;
  pasteText(view, address);
  const { schema, tr } = view.state;
  closeHistory(tr).replaceWith(from, from + address.length, schema.nodes.image.create({ src: address }));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)).scrollIntoView());
}

function pasteEmbeds(view, embeds) {
  const { schema, tr } = view.state;
  closeHistory(tr).deleteSelection();
  let at = tr.selection.from;
  embeds.forEach((embed, i) => {
    const node = schema.nodes.embed.create(embedAttributes(embed));
    at = insertMedia(tr, i ? at + node.nodeSize : at, node);
  });
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at))
    .scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
}

/** Pasted text that is one address or an embed code. True when it was used. */
function pasteAddress(view, pasted) {
  const text = pasted.trim();
  const embeds = canHoldBlocks(view.state.selection.$from) && readEmbedCode(text);
  if (embeds) {
    pasteEmbeds(view, embeds);
    return true;
  }
  if (!onEmptyLine(view.state) || /\s/.test(text)) return false;
  if (isPictureFile(text)) {
    pastePicture(view, text);
    return true;
  }
  if (!/^https?:\/\//i.test(text) || !toEmbedSrc(text) || !canHoldBlocks(view.state.selection.$from)) {
    return false;
  }
  const { from } = view.state.selection;
  pasteText(view, text, tr => offerEmbed(tr, from, from + text.length));
  return true;
}

export const MediaInput = Extension.create({
  name: 'mediaInput',
  // Before anything that pastes text or handles Enter for a line.
  priority: 3000,

  // Not an empty object: Tiptap would merge `context` into it, and use a copy.
  addOptions: () => ({ context: null }),

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => lineAfter(editor),
      'Shift-Enter': () => lineAfter(editor),
      Backspace: () => selectBeside(editor, -1),
      Delete: () => selectBeside(editor, 1),
    };
  },

  addProseMirrorPlugins() {
    const { editor, options: { context } } = this;
    return [
      uploadsPlugin(),
      embedOfferPlugin(),
      new Plugin({
        props: {
          handleTextInput: (view, from, to, text) => typeAfter(editor, text),

          handlePaste(view, event, slice, preferPlain) {
            const data = event.clipboardData;
            const files = filesIn(data, slice);
            // A file that is not a picture is for whoever knows what to do with it.
            if (files.some(isPicture)) {
              addFiles(editor, context, files, view.state.selection.to);
              return true;
            }
            return !!data && !preferPlain && pasteAddress(view, data.getData('text/plain') || '');
          },

          /**
           * As the editor does it, and also when the node is selected already.
           * The browser puts a cursor of its own near what is pressed, and
           * after a quick tap that would be the selection.
           */
          handleClickOn(view, pos, node, nodePos, event, isDirect) {
            if (!isDirect || !isMedia(node) || event.shiftKey || event.ctrlKey || event.metaKey) return false;
            view.focus();
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
            return true;
          },

          handleDrop(view, event, slice, moved) {
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            // Dragging a picture out of the text may offer it as a file, too.
            if (view.dragging) {
              const { node: dragged } = view.dragging;
              if (!moved || !dragged || !at) return false;
              const target = dropPoint(view.state.doc, at.pos, slice);
              return moveLonePicture(view, dragged, target === null ? at.pos : target);
            }
            const files = filesIn(event.dataTransfer, slice);
            if (!files.length) return false;
            // The browser would leave the page to show the file.
            addFiles(editor, context, files, at ? at.pos : view.state.selection.to);
            return true;
          },
        },
      }),
    ];
  },
});
