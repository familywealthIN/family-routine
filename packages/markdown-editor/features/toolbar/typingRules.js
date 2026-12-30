/**
 * Formatting typed as markdown: `**bold**` turns bold as its last character is
 * typed, and Backspace or undo right after brings the characters back.
 *
 * These replace Tiptap's own rules for the same marks, which want a space
 * before the opening characters, so `(**bold**)` stays as it is, and which
 * turn `2 * 3 * 4` into italics.
 */
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { toHref } from './links';

/** Tiptap extensions whose typing rules these take over from. */
export const REPLACED = ['bold', 'italic', 'strike', 'highlight'];

const MARKS = {
  '**': 'bold',
  __: 'bold',
  '*': 'italic',
  _: 'italic',
  '~~': 'strike',
  '==': 'highlight',
  '++': 'underline',
  '^': 'superscript',
  '~': 'subscript',
};

/** Stands for what is not text to these rules: pictures, code, addresses. */
const OTHER = '￼';
// Scripts that put spaces between words. In the others (Chinese, Japanese)
// formatting may start right after a letter.
const LETTER = /[\wÀ-῿]/;
const isLetter = char => !!char && LETTER.test(char);
// `\\*not this*`; and `^_^ or ^_^` is two faces.
const blocks = char => /[\\^]/.test(char || '');
const isSpace = char => !char || /\s/.test(char);

/** The textblock's text before `$pos`, one character per position. */
function textBefore($pos, isHidden) {
  let text = '';
  $pos.parent.forEach((node, offset) => {
    if (offset >= $pos.parentOffset) return;
    const hidden = !node.isText || node.marks.some(isHidden);
    text += hidden ? OTHER.repeat(node.nodeSize) : node.text;
  });
  return text.slice(0, $pos.parentOffset);
}

const isCode = mark => mark.type.name === 'code';
const isCodeOrLink = mark => isCode(mark) || mark.type.name === 'link';

/** Where the run of `char` that ends before `end` starts. */
function runStart(text, end) {
  let start = end - 1;
  while (start > 0 && text[start - 1] === text[end - 1]) start -= 1;
  return start;
}

/** Index of the delimiter that opens what one at `close` closes, or -1. */
function findOpening(text, close, delimiter) {
  const { length } = delimiter;
  // H~2~O and x^2^ are what these two are for; elsewhere a delimiter inside a
  // word is part of it, as in snake_case and 2*3.
  const inWords = /^[~^]$/.test(delimiter);
  let end = text.lastIndexOf(delimiter[0], close - 1) + 1;
  while (end > 0) {
    const start = runStart(text, end);
    const [before, after] = [text[start - 1], text[end]];
    // `***both***`: the inner pair leaves two on each side for the outer one.
    const fits = end - start === length || (/^[*_]$/.test(delimiter) && end - start === 3);
    if (fits && (inWords || !isLetter(before) || !isLetter(after))) {
      const opens = !isSpace(after) && !blocks(before) && (inWords || !isLetter(before));
      return opens ? end - length : -1;
    }
    end = text.lastIndexOf(delimiter[0], start - 1) + 1;
    if (start === 0) return -1;
  }
  return -1;
}

/** The change for formatting that ends at `$pos`, or null. */
function formatting($pos) {
  const visible = textBefore($pos, isCode);
  const start = runStart(visible, visible.length);
  const delimiter = visible.slice(start);
  const type = $pos.doc.type.schema.marks[MARKS[delimiter]];
  if (!type || isSpace(visible[start - 1])) return null;
  // The address of a link is no place for formatting to start.
  const text = textBefore($pos, isCodeOrLink).slice(0, start);
  const open = findOpening(text, start, delimiter);
  const content = text.slice(open + delimiter.length);
  if (open < 0 || !content) return null;
  // Markdown allows no spaces in these; and `^_^` is a face.
  if (/^[~^]$/.test(delimiter) && (/\s/.test(content) || !/[^\s!-/:-@[-`{-~]/.test(content))) return null;

  const from = $pos.start() + open;
  const to = $pos.start() + start;
  const { length } = delimiter;
  let allowed = $pos.parent.type.allowsMarkType(type);
  $pos.doc.nodesBetween(from + length, to, (node) => {
    if (node.marks.some(mark => mark.type !== type
      && (type.excludes(mark.type) || mark.type.excludes(type)))) allowed = false;
  });
  return !allowed ? null : {
    type,
    apply: tr => tr
      .delete(to, to + length)
      .delete(from, from + length)
      .addMark(from, to - length, type.create()),
  };
}

const LINK = /(^|[^!\\])\[([^[\]]*[^[\]\s][^[\]]*)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"([^"]*)")?\)$/;

/** The change for `[text](address)` that ends at `$pos`, or null. */
function link($pos, md) {
  const type = $pos.doc.type.schema.marks.link;
  const found = LINK.exec(textBefore($pos, mark => (
    isCode(mark) || (mark.type === type && !mark.attrs.auto))));
  const href = found && $pos.parent.type.allowsMarkType(type) && toHref(md, found[3]);
  if (!href) return null;
  const from = ($pos.start() + found.index) + found[1].length;
  const end = from + 1 + found[2].length;
  return {
    type,
    apply: tr => tr
      .delete(end, $pos.pos)
      .delete(from, from + 1)
      .removeMark(from, end - 1, type)
      .addMark(from, end - 1, type.create({ href, title: found[4] || null })),
  };
}

function conversionAt(doc, pos, md) {
  const $pos = doc.resolve(pos);
  const { parent, nodeBefore } = $pos;
  if (!parent.isTextblock || parent.type.spec.code || !nodeBefore || !nodeBefore.isText
    || nodeBefore.marks.some(isCode)) return null;
  const last = nodeBefore.text[nodeBefore.text.length - 1];
  return last === ')' ? link($pos, md) : formatting($pos);
}

const key = new PluginKey('typedFormatting');

export function typingRules(editor) {
  /** Converts what ends at `pos`; `typed` characters of it are a step of their own. */
  function convert(view, pos, typed) {
    const conversion = conversionAt(view.state.doc, pos, editor.markdown.md);
    if (!conversion) return false;
    const { tr } = view.state;
    conversion.apply(tr);
    // Its own undo step, so that undo gives back the characters.
    closeHistory(tr).setMeta(key, {
      transform: tr, from: pos - typed.length, to: pos, text: typed,
    });
    view.dispatch(tr);
    // Last, as links being brought up to date in between would forget it.
    view.dispatch(view.state.tr.removeStoredMark(conversion.type));
    return true;
  }

  return new Plugin({
    key,
    // Tiptap's `undoInputRule`, which Backspace runs, looks for this and for a
    // state of this shape.
    isInputRules: true,
    state: {
      init: () => null,
      apply(tr, last) {
        const conversion = tr.getMeta(key);
        if (conversion) return conversion;
        const root = tr.getMeta('appendedTransaction');
        if (last && root && root.getMeta(key)) {
          const transform = new Transform(last.transform.before);
          last.transform.steps.concat(tr.steps).forEach(step => transform.step(step));
          return { ...last, transform };
        }
        return tr.docChanged || tr.selectionSet ? null : last;
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (view.composing || !/[*_~=+^)]$/.test(text)) return false;
        const typing = view.state.tr.insertText(text, from, to);
        if (!conversionAt(typing.doc, from + text.length, editor.markdown.md)) return false;
        view.dispatch(typing.scrollIntoView());
        convert(view, from + text.length, text);
        return true;
      },
      handleDOMEvents: {
        // Phone keyboards compose every word, and are left alone until done.
        compositionend(view) {
          setTimeout(() => {
            if (view.isDestroyed || view.composing) return;
            const { empty, from } = view.state.selection;
            if (empty) convert(view, from, '');
          });
          return false;
        },
      },
    },
  });
}
