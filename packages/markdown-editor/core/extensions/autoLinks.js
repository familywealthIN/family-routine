import { Extension } from '@tiptap/core';
import { Mark } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const key = new PluginKey('autoLinks');
const isAuto = mark => mark.type.name === 'link' && mark.attrs.auto;

/** A textblock's text as markdown will see it: one run per set of marks. */
function textRuns(textblock, start) {
  const runs = [];
  let last = null;
  textblock.forEach((node, offset) => {
    const marks = node.marks.filter(mark => !isAuto(mark));
    const linkable = node.isText
      && !marks.some(mark => mark.type.name === 'link' || mark.type.name === 'code');
    if (!linkable) {
      last = null;
      return;
    }
    if (!last || !Mark.sameSet(last.marks, marks)) {
      const afterEscape = !!last && last.marks.some(mark => mark.type.name === 'escaped');
      last = {
        marks, afterEscape, from: start + offset, text: '', links: [],
      };
      runs.push(last);
    }
    const auto = node.marks.find(isAuto);
    if (auto) {
      const from = last.from + last.text.length;
      last.links.push({ from, to: from + node.text.length, href: auto.attrs.href });
    }
    last.text += node.text;
  });
  return runs;
}

/**
 * Links bare URLs while typing, using the same rules the read-only view links
 * them with, and unlinks them when an edit breaks the URL.
 */
export const AutoLinks = Extension.create({
  name: 'autoLinks',

  addProseMirrorPlugins() {
    const { editor } = this;

    function relink(tr, from, to) {
      const { md } = editor.markdown;
      const type = editor.schema.marks.link;
      tr.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock || node.type.spec.code) return !node.isTextblock;
        textRuns(node, pos + 1).forEach((run) => {
          const wanted = (md.linkify.match(run.text) || [])
            // As markdown-it has it: `https\://example.com` is not a link.
            .filter(match => !(run.afterEscape && match.index === 0))
            .map(match => ({
              from: run.from + match.index,
              to: run.from + match.lastIndex,
              href: md.normalizeLink(match.url),
            }))
            .filter(link => md.validateLink(link.href));
          if (JSON.stringify(wanted) === JSON.stringify(run.links)) return;
          run.links.forEach(link => tr.removeMark(link.from, link.to, type));
          wanted.forEach(link => (
            tr.addMark(link.from, link.to, type.create({ href: link.href, auto: true }))
          ));
        });
        return false;
      });
      return tr.docChanged ? tr : null;
    }

    return [
      new Plugin({
        key,
        appendTransaction(transactions, oldState, state) {
          const rescan = transactions.some(tr => tr.getMeta(key));
          const composing = transactions.some(tr => tr.getMeta('composition') !== undefined);
          if (!editor.markdown || (!rescan && (composing || !transactions.some(tr => tr.docChanged)))) {
            return null;
          }
          if (rescan) {
            const { $from, $to } = state.selection;
            return relink(state.tr, $from.start(), $to.end());
          }
          const from = state.doc.content.findDiffStart(oldState.doc.content);
          if (from === null) return null;
          const { a: to } = state.doc.content.findDiffEnd(oldState.doc.content);
          const size = state.doc.content.size;
          return relink(state.tr, Math.min(from, size), Math.min(Math.max(from, to), size));
        },
        props: {
          handleDOMEvents: {
            // Changing marks under an input method breaks its composition, so
            // the text it wrote is looked at once it is done.
            compositionend(view) {
              setTimeout(() => {
                if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true));
              });
              return false;
            },
          },
        },
      }),
    ];
  },
});
