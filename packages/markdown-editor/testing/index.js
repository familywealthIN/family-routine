/**
 * Helpers for feature tests. All of them run on the real schema and the real
 * markdown reader and writer; nothing is stubbed.
 */
import { createEditor } from '../core/createEditor';
import { composeDialect } from '../core/registry';
import { createViewDialect } from '../core/markdown/dialect';

/** A mounted editor. Returns `{ editor, changes, press, type, destroy }`. */
export function openEditor(value = '', features = [], options = {}) {
  const changes = [];
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({
    value, features, onChange: markdown => changes.push(markdown), ...options,
  });
  editor.mount(element);
  return {
    editor,
    changes,

    /** Presses a key: `press('Enter')`, `press('b', { metaKey: true })`. */
    press(key, modifiers = {}) {
      const event = new KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true, ...modifiers,
      });
      editor.view.dom.dispatchEvent(event);
      return event;
    },

    /** Types at the selection, one character at a time, running input rules. */
    type(text) {
      Array.from(text).forEach((char) => {
        const { from, to } = editor.state.selection;
        const deny = editor.view.someProp('handleTextInput', handle => (
          handle(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to))
        ));
        if (!deny) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
      });
    },

    destroy() {
      editor.destroy();
      element.remove();
    },
  };
}

/** The document `markdown` opens as, in ProseMirror's compact notation. */
export function readsAs(markdown, features = []) {
  const { editor, destroy } = openEditor(markdown, features);
  const text = editor.state.doc.toString();
  destroy();
  return text;
}

/**
 * Writes every block of `markdown` afresh, as if each had been edited, and
 * returns the markdown. `rewrite(x) === x` means x is in the editor's own
 * style; `reads(rewrite(x))` equal to `reads(x)` means nothing is lost.
 */
export function rewrite(markdown, features = []) {
  const { editor, destroy } = openEditor(markdown, features);
  // Fresh nodes: the writer keeps the source of the ones it parsed.
  const doc = editor.schema.nodeFromJSON(editor.state.doc.toJSON());
  const text = editor.markdown.serialize(doc);
  destroy();
  return text;
}

/** The HTML the read-only view shows for `markdown`. */
export function renderView(markdown, features = [], env = {}) {
  return createViewDialect(composeDialect(features)).render(markdown, env);
}

/** Selects the first occurrence of `text`, or puts the cursor after it. */
export function select(editor, text, { cursor = false } = {}) {
  let found = null;
  editor.state.doc.descendants((node, pos) => {
    if (found || !node.isTextblock) return !found;
    const at = node.textBetween(0, node.content.size, null, '￼').indexOf(text);
    if (at >= 0) found = { from: pos + 1 + at, to: pos + 1 + at + text.length };
    return false;
  });
  if (!found) throw new Error(`"${text}" is not in the document`);
  editor.commands.setTextSelection(cursor ? found.to : found);
  return found;
}
