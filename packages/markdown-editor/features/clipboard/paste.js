/**
 * Pasting text, and dropping it from outside. This comes last. What others
 * know better they have taken by now:
 *
 * - media: pictures, embed codes, and an address that can be shown on an
 *   empty line;
 * - toolbar: an address over selected text, which makes it a link;
 * - table: cells, rows and tabs in a table, and cells without HTML;
 * - code: anything in a code block, and lines from VS Code.
 *
 * Any other address is text here, and the core makes it a link.
 */
import { Extension } from '@tiptap/core';
import { DOMParser } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { insert, insertAt } from './insert';
import {
  readHtml, readLines, readText, toSlice,
} from './read';
import { isOurs, restore } from './sharedHtml';

const isCode = mark => mark.type.name === 'code';

/** The text of the event that is being handled, for HTML that needs it. */
function eventText() {
  let text = '';
  const remember = data => () => {
    text = data ? data.getData('text/plain').replace(/\r\n?/g, '\n') : '';
    // The event is over by then, and `pasteHTML` has none of its own.
    Promise.resolve().then(() => { text = ''; });
    return false;
  };
  return {
    get: () => text,
    listeners: {
      paste: (view, event) => remember(event.clipboardData)(),
      drop: (view, event) => remember(event.dataTransfer)(),
    },
  };
}

function pastePlugin(editor) {
  const text = eventText();
  let ours = false;
  // ProseMirror fits what is read into where the cursor is, wrapping it in
  // cells and items. `insert` does that better, so it gets the original.
  let original = null;

  const parser = {
    parseSlice(dom, options) {
      if (ours) return DOMParser.fromSchema(editor.schema).parseSlice(restore(dom), options);
      original = readHtml(editor, dom, text.get());
      return toSlice(editor, original);
    },
  };

  return new Plugin({
    props: {
      handleDOMEvents: text.listeners,
      clipboardParser: parser,

      transformPastedHTML(html) {
        original = null;
        ours = isOurs(html);
        // Other apps are made with ProseMirror as well, for other nodes.
        return ours ? html : html.replace(/\sdata-pm-slice=("[^"]*"|'[^']*')/gi, '');
      },

      transformPastedText(pasted) {
        original = null;
        return pasted;
      },

      clipboardTextParser(pasted, $context, isPlain, view) {
        const lines = pasted.replace(/\r\n?/g, '\n');
        const marks = view.state.storedMarks || $context.marks();
        original = isPlain || marks.some(isCode)
          ? readLines(editor, lines, marks) : readText(editor, lines, marks);
        return toSlice(editor, original);
      },

      transformPasted(slice, view) {
        // What is dragged from here to there stays as it is.
        if (view.dragging) return slice;
        const content = original || slice.content;
        original = null;
        return toSlice(editor, content);
      },

      handlePaste(view, event, slice) {
        if (!slice.content.childCount) return false;
        insert(view, slice);
        return true;
      },

      handleDrop(view, event, slice, moved) {
        if (moved || view.dragging || !slice.content.childCount) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (!at) return false;
        insertAt(view, at.pos, slice);
        view.focus();
        return true;
      },
    },
  });
}

export const PasteText = Extension.create({
  name: 'pasteText',
  // After every other feature: they return true for what is theirs.
  priority: 10,

  onBeforeCreate() {
    // These would read `**` in text that was pasted as it is.
    this.editor.options.enablePasteRules = false;
  },

  addProseMirrorPlugins() {
    return [pastePlugin(this.editor)];
  },
});

/** Safari and the iOS app have another key for this, and none in their menus. */
const lacksPlainPaste = () => /AppleWebKit/.test(navigator.userAgent)
  && !/Chrome|Chromium|Android/.test(navigator.userAgent);

/** Mod-Shift-v: the text and nothing else, so nobody else gets to see it. */
export const PasteLiterally = Extension.create({
  name: 'pasteLiterally',
  priority: 5000,

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-v': ({ editor }) => {
        const { clipboard } = navigator;
        if (!lacksPlainPaste() || !clipboard || !clipboard.readText) return false;
        clipboard.readText().then((text) => {
          if (text && !editor.isDestroyed) editor.view.pasteText(text);
        }, () => {});
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handlePaste(view, event, slice, isPlain) {
          // Selected cells are filled one by one, which the table does.
          const { selection } = view.state;
          if (!isPlain || !slice.content.childCount || selection.$anchorCell) return false;
          insert(view, slice);
          return true;
        },
      },
    })];
  },
});
