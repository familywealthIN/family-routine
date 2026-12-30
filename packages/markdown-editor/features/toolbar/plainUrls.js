/**
 * An address that is not a link. Markdown links every bare URL, and the one
 * way to say "not this one" that all renderers follow is a backslash inside
 * it: `https\://example.com`. In the document that backslash is the `escaped`
 * mark on the character after it.
 *
 * So a removed link stays removed, in the note and wherever it is read; the
 * address looks like any other text; and one that was written with the
 * backslash does not turn into a link when its paragraph is edited.
 */
import { Mark } from '@tiptap/core';
import { Mark as ProseMirrorMark } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/** Characters no URL does without, and markdown can escape. */
const BREAKING = /[:.@]/;

/** Whether escaping the character at `index` is what keeps a URL plain. */
function breaksUrl(linkify, text, index) {
  return BREAKING.test(text[index])
    && (linkify.match(text) || []).some(url => url.index < index && index < url.lastIndex);
}

/** Marks `url` (`{ from, text }`) in `tr` to stay plain text. */
export function keepPlain(tr, url) {
  const { escaped, code } = tr.doc.type.schema.marks;
  const at = url.from + url.text.search(BREAKING);
  if (!tr.doc.rangeHasMark(at, at + 1, code)) tr.addMark(at, at + 1, escaped.create());
}

/** Text that markdown reads in one go, as lists of `{ text, escaped, at }`. */
function documentRuns(textblock, start) {
  const runs = [];
  let last = null;
  textblock.forEach((node, offset) => {
    const marks = node.marks.filter(mark => mark.type.name !== 'escaped');
    const readable = node.isText && !marks.some(mark => /^(code|link)$/.test(mark.type.name));
    if (!last || !readable || !ProseMirrorMark.sameSet(last.marks, marks)) {
      last = { marks, readable, parts: [] };
      runs.push(last);
    }
    last.parts.push({
      text: node.text || '￼',
      escaped: marks.length < node.marks.length,
      at: start + offset,
    });
  });
  return runs;
}

/** Calls `visit(part, index)` with each part's place in the run's text. */
function eachPart(parts, visit) {
  let index = 0;
  parts.forEach((part) => {
    visit(part, index);
    index += part.text.length;
  });
}

export const PlainUrls = Mark.create({
  name: 'escaped',
  // Written innermost, right before its character; only code goes further in.
  priority: 42,
  inclusive: false,
  keepOnSplit: false,

  parseHTML: () => [{ tag: 'span[data-plain-url]' }],
  renderHTML: () => ['span', { 'data-plain-url': '' }, 0],

  addProseMirrorPlugins() {
    const { editor, type } = this;
    return [
      new Plugin({
        key: new PluginKey('plainUrls'),
        /** Takes the mark off once an edit has left it without a URL to break. */
        appendTransaction(transactions, oldState, { doc, tr }) {
          // Changing marks under an input method breaks its composition.
          if (!editor.markdown || !transactions.some(each => each.docChanged)
            || transactions.some(each => each.getMeta('composition') !== undefined)) return null;
          const from = doc.content.findDiffStart(oldState.doc.content);
          if (from === null) return null;
          const to = Math.max(from, doc.content.findDiffEnd(oldState.doc.content).a);
          const { linkify } = editor.markdown.md;
          doc.nodesBetween(
            Math.min(from, doc.content.size),
            Math.min(to, doc.content.size),
            (node, pos) => {
              if (!node.isTextblock) return true;
              documentRuns(node, pos + 1).forEach(({ parts, readable }) => {
                if (!parts.some(({ escaped }) => escaped)) return;
                const text = parts.map(part => part.text).join('');
                eachPart(parts, ({ escaped, at, text: { length } }, index) => {
                  if (!escaped) return;
                  if (length > 1 || !readable || !breaksUrl(linkify, text, index)) {
                    tr.removeMark(at, at + length, type);
                  }
                });
              });
              return false;
            },
          );
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

const isText = token => token.type === 'text' || token.type === 'text_special';

/** Reads the backslash back in: wraps the character it escapes in tokens. */
function readPlainUrls(state) {
  const { linkify } = state.md;
  state.tokens.forEach((block) => {
    if (!block.children || !block.children.some(token => token.info === 'escape')) return;
    const children = [];
    let run = [];
    const flush = () => {
      const text = run.map(token => token.content).join('');
      eachPart(run.map(token => ({ token, text: token.content })), ({ token }, index) => {
        if (token.info !== 'escape' || !breaksUrl(linkify, text, index)) {
          children.push(token);
          return;
        }
        children.push(
          new state.Token('rn_plain_url_open', '', 1),
          token,
          new state.Token('rn_plain_url_close', '', -1),
        );
      });
      run = [];
    };
    block.children.forEach((token) => {
      if (isText(token)) {
        run.push(token);
        return;
      }
      flush();
      children.push(token);
    });
    flush();
    block.children = children;
  });
}

export const plainUrlSyntax = {
  // The view needs nothing: markdown-it already leaves these alone.
  markdownItEditor: md => md.core.ruler.after('linkify', 'rn_plain_urls', readPlainUrls),
  tokens: { rn_plain_url: { mark: 'escaped' } },
  marks: { escaped: { open: '\\', close: '' } },
};
