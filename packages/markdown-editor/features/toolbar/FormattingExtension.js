/** What formatting and links need from the editor itself: keys, typing, clicks. */
import { Extension, isMacOS } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { marks } from '../../core/marks';
import {
  applyLink, isAddress, linkFromDom, linkTarget, openLink, toHref,
} from './links';
import { REPLACED, typingRules } from './typingRules';

const key = new PluginKey('linkTarget');

/**
 * Shows which text a link is being added to. The browser stops drawing the
 * selection once a field has the focus. Null takes it away.
 */
export function showLinkTarget(editor, range) {
  if (editor.isDestroyed || (!range && !key.getState(editor.state))) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, { range }).setMeta('addToHistory', false));
}

const linkTargetPlugin = () => new Plugin({
  key,
  state: {
    init: () => null,
    apply(tr, range) {
      const shown = tr.getMeta(key);
      if (shown) return shown.range;
      // The card that asked for it closes when the text changes.
      return tr.docChanged ? null : range;
    },
  },
  props: {
    decorations(state) {
      const range = key.getState(state);
      if (!range) return null;
      const { from, to } = range;
      return DecorationSet.create(state.doc, [from < to
        ? Decoration.inline(from, to, { class: 'rn-md-link-target' })
        : Decoration.widget(from, () => {
          const caret = document.createElement('span');
          caret.className = 'rn-md-link-caret';
          return caret;
        }, { ignoreSelection: true })]);
    },
  },
});

/** Takes off all formatting; a link is not formatting, it is content. */
export function clearFormatting(editor) {
  const { state, view } = editor;
  const { schema, selection, tr } = state;
  const types = marks.map(mark => schema.marks[mark.id]).filter(Boolean);
  types.forEach((type) => {
    if (selection.empty) tr.removeStoredMark(type);
    else tr.removeMark(selection.from, selection.to, type);
  });
  view.dispatch(tr);
  return true;
}

export const hasFormatting = ({ doc, schema, selection }) => marks.some(({ id }) => (
  schema.marks[id] && doc.rangeHasMark(selection.from, selection.to, schema.marks[id])));

/** An address pasted over text links the text. */
function pasteOver(editor, event) {
  const { state } = editor;
  const { empty, $from, $to } = state.selection;
  if (empty || !(state.selection instanceof TextSelection) || !$from.sameParent($to)) return false;
  const text = event.clipboardData ? event.clipboardData.getData('text/plain').trim() : '';
  const { md } = editor.markdown;
  // `isAddress` knows no `localhost`, and `toHref` would take any `a.bc`.
  const href = isAddress(md, text) || /^[a-z]+:\/\/\S+$/i.test(text) ? toHref(md, text) : '';
  const target = href && linkTarget(state);
  // One address over another replaces it.
  if (!target || isAddress(md, state.doc.textBetween(target.from, target.to))) return false;
  let hasCode = false;
  state.doc.nodesBetween(target.from, target.to, (node) => {
    if (node.marks.some(mark => mark.type.name === 'code')) hasCode = true;
  });
  if (hasCode) return false;
  applyLink(editor, target, { href });
  return true;
}

const isModClick = event => (isMacOS() ? event.metaKey : event.ctrlKey);

/** A click in a link places the cursor, as in any text; with Mod it opens. */
const linkClicks = editor => new Plugin({
  key: new PluginKey('linkClicks'),
  props: {
    handleClick(view, pos, event) {
      const link = event.button === 0 && isModClick(event) && linkFromDom(view, event.target);
      if (!link) return false;
      openLink(editor.markdown.md, link.href);
      return true;
    },
    handleDOMEvents: {
      click(view, event) {
        if (linkFromDom(view, event.target)) event.preventDefault();
        return false;
      },
    },
    handlePaste: (view, event) => pasteOver(editor, event),
  },
});

export const Formatting = Extension.create({
  name: 'formatting',
  // Ahead of whatever else reads the clipboard: this only takes an address.
  priority: 2000,

  onBeforeCreate() {
    const { options, extensionManager } = this.editor;
    const enabled = options.enableInputRules;
    if (!enabled) return;
    options.enableInputRules = (Array.isArray(enabled) ? enabled : extensionManager.extensions)
      .map(extension => extension.name || extension)
      .filter(name => !REPLACED.includes(name));
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      'Mod-k': () => {
        editor.emit('openLink');
        return true;
      },
      'Mod-\\': () => clearFormatting(editor),
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    const rules = editor.options.enableInputRules ? [typingRules(editor)] : [];
    return [...rules, linkTargetPlugin(), linkClicks(editor)];
  },
});
