/** The keys, typing rules and pasting of code blocks. */
import { Extension, InputRule } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { canHoldBlocks } from '../../core/blocks';
import {
  backToText, codeAround, indent, leaveAbove, leaveBelow, leaveCode, newLine, outdent, selectCode,
} from './commands';
import { isPlain, splitInfo } from './languages';
import { NO_CORRECTIONS } from './nodeView';

/** ``` or ~~~ and maybe a language, ended by a space or Enter. */
const FENCE = /^(?:```|~~~)([^\s`~{:,]*)\s$/;

/** Turns the line the cursor is in into a code block. */
const makeCode = language => ({ state, commands }) => {
  const { $from } = state.selection;
  const { codeBlock } = state.schema.nodes;
  const index = $from.index(-1);
  const fits = $from.node(-1).canReplaceWith(index, index + 1, codeBlock);
  // The line a to-do is named by, or a toggle, has to come out of it first.
  return (fits || commands.toText({ inside: true })) && commands.setNode('codeBlock', { language });
};

/** What was copied, as text. The slice is for the rare HTML without any. */
function pastedText({ clipboardData }, slice) {
  const text = clipboardData && clipboardData.getData('text/plain');
  return (text || slice.content.textBetween(0, slice.content.size, '\n', '\n'))
    .replace(/\r\n?/g, '\n');
}

/** The language of lines copied in VS Code, which says so, or null. */
function editorLanguage({ clipboardData }) {
  try {
    const { mode } = JSON.parse(clipboardData.getData('vscode-editor-data'));
    return isPlain(mode) || mode === 'markdown' ? null : splitInfo(mode).language;
  } catch (error) {
    return null;
  }
}

function pasteAsBlock(view, event, slice) {
  const { state } = view;
  const language = editorLanguage(event);
  if (!language || !canHoldBlocks(state.selection.$from)) return null;
  const text = pastedText(event, slice).replace(/\n$/, '');
  if (!text.includes('\n')) return null;
  const { codeBlock } = state.schema.nodes;
  return state.tr.replaceSelectionWith(codeBlock.create({ language }, state.schema.text(text)));
}

function handlePaste(view, event, slice) {
  let tr = null;
  if (!codeAround(view.state)) {
    tr = pasteAsBlock(view, event, slice);
  } else if (pastedText(event, slice)) {
    tr = view.state.tr.insertText(pastedText(event, slice));
  }
  if (!tr) return false;
  view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
  return true;
}

export const CodeTyping = Extension.create({
  name: 'codeTyping',
  // Before the block shortcuts, and before `Mod-a` selects blocks.
  priority: 1200,

  addKeyboardShortcuts() {
    const run = command => () => command(this.editor.state, this.editor.view.dispatch);
    return {
      Tab: run(indent),
      'Shift-Tab': run(outdent),
      Enter: run(newLine),
      'Shift-Enter': run(newLine),
      'Mod-Enter': run(leaveCode),
      ArrowDown: run(leaveBelow),
      ArrowUp: run(leaveAbove),
      Backspace: run(backToText),
      'Shift-Backspace': run(backToText),
      'Mod-Backspace': run(backToText),
      'Alt-Backspace': run(backToText),
      'Mod-a': run(selectCode),
    };
  },

  addInputRules() {
    return [new InputRule({
      find: FENCE,
      handler: ({ state, range, match, chain }) => {
        if (!canHoldBlocks(state.selection.$from)) return null;
        chain().deleteRange(range).command(makeCode(match[1])).run();
        return undefined;
      },
    })];
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('codeTyping'),
      props: {
        handlePaste,
        // Phones read these from the text area, not from the block.
        attributes: state => (codeAround(state) ? NO_CORRECTIONS : null),
      },
    })];
  },
});
