/** Colours the code blocks in the editor, as decorations over the text. */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findLanguage } from './languages';
import { loadedHighlighter, loadHighlighter } from './loadHighlighter';

/** Set on a transaction that is only there to catch up with the colours. */
const key = new PluginKey('codeHighlighting');

function codeBlocks(doc) {
  const blocks = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'codeBlock') blocks.push({ node, pos });
    return !node.isTextblock;
  });
  return blocks;
}

const colours = ({ node, pos }) => loadedHighlighter()(node.textContent, node.attrs.language)
  .map(({ from, to, className }) => (
    Decoration.inline(pos + 1 + from, pos + 1 + to, { class: className })
  ));

/**
 * The plugin's state is `{ blocks, set }`: the blocks as they were coloured,
 * and the colours. A node is never changed, only replaced, so a block that is
 * still the same node needs nothing but its colours moved along.
 */
function catchUp({ blocks: before, set: old }, tr) {
  const coloured = new Map();
  before.forEach(({ node, pos }) => {
    const { pos: now, deletedAfter } = tr.mapping.mapResult(pos);
    if (!deletedAfter) coloured.set(now, node);
  });
  let set = old.map(tr.mapping, tr.doc);
  // Redrawing the text under an input method makes it lose its place.
  if (tr.getMeta('composition') !== undefined) {
    return { blocks: Array.from(coloured, ([pos, node]) => ({ pos, node })), set };
  }
  const blocks = codeBlocks(tr.doc);
  blocks.filter(({ node, pos }) => coloured.get(pos) !== node).forEach((block) => {
    set = set.remove(set.find(block.pos, block.pos + block.node.nodeSize))
      .add(tr.doc, colours(block));
  });
  return { blocks, set };
}

export const CodeHighlighting = Extension.create({
  name: 'codeHighlighting',

  addProseMirrorPlugins() {
    const refresh = (view) => {
      if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true));
    };
    return [new Plugin({
      key,
      state: {
        init: () => ({ blocks: [], set: DecorationSet.empty }),
        apply: (tr, value) => (
          loadedHighlighter() && (tr.docChanged || tr.getMeta(key)) ? catchUp(value, tr) : value
        ),
      },
      props: {
        decorations(state) { return key.getState(state).set; },
        handleDOMEvents: {
          // After ProseMirror has read the last of what was typed.
          compositionend: (view) => { setTimeout(() => refresh(view)); },
        },
      },
      view(view) {
        let isWaiting = false;
        const load = ({ state }) => {
          const isNeeded = () => codeBlocks(state.doc)
            .some(({ node }) => findLanguage(node.attrs.language));
          if (isWaiting || loadedHighlighter() || !isNeeded()) return;
          isWaiting = true;
          loadHighlighter().then((highlight) => {
            isWaiting = false;
            if (highlight) refresh(view);
          });
        };
        // It may be here already, from another editor or a view.
        if (loadedHighlighter()) Promise.resolve().then(() => refresh(view));
        else load(view);
        return {
          update(current, { doc }) {
            if (current.state.doc !== doc) load(current);
          },
        };
      },
    })];
  },
});
