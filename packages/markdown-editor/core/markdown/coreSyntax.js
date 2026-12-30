/**
 * How the core nodes and marks read from and write to markdown. Features add
 * theirs through the same four maps (`tokens`, `handlers`, `nodes`, `marks`).
 */
import { Mark } from '@tiptap/pm/model';
import { coreBlocks } from '../blocks';
import { encodeCharacter } from './escape';

const wrapping = delimiter => ({
  open: delimiter,
  close: delimiter,
  mixable: true,
  expelEnclosingWhitespace: true,
});

/** `^a b^` ends at the space unless it is escaped, and holds text only. */
const tight = delimiter => ({ ...wrapping(delimiter), mixable: false });

/** The delimiter for a code span: longer than any run of backticks inside. */
function backticks(node, closing) {
  const longest = (node.text.match(/`+/g) || []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(longest + 1);
  // One space each side is markdown's own way out when the text needs it.
  const pad = /^`|`$|^\s.*\S.*\s$/.test(node.text) ? ' ' : '';
  return closing ? pad + fence : fence + pad;
}

/**
 * `==https://example.com/a==` links up to the last `=`, and nothing closes.
 * Stars are fine: markdown-it leaves those out of an address.
 */
function takesInDelimiter(node, parent, index) {
  const link = node.marks.find(mark => mark.type.name === 'link' && mark.attrs.auto);
  if (!link || !/^https?:\/\/[^\s<>]+$/.test(node.text)) return false;
  const [before, after] = [index - 1, index + 1].map(i => parent.maybeChild(i));
  // Only an address as a whole can be put between angle brackets.
  if ([before, after].some(other => other && link.isInSet(other.marks))) return false;
  return node.marks.some(mark => !/^(link|bold|italic|code)$/.test(mark.type.name)
    && !(after && mark.isInSet(after.marks)));
}

function hasContentAfter(parent, index) {
  for (let i = index + 1; i < parent.childCount; i += 1) {
    const node = parent.child(i);
    if (node.isText ? node.text.trim() : node.type.name !== 'hardBreak') return true;
  }
  return false;
}

/** A URL as a link destination: no bare spaces, brackets balanced. */
export function linkDestination(href) {
  return String(href || '')
    .replace(/\s/g, encodeURIComponent)
    .replace(/[()\\]/g, '\\$&')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E');
}

export function linkTitle(title) {
  return title ? ` "${title.replace(/["\\]/g, '\\$&')}"` : '';
}

export default {
  name: 'core',

  blocks: coreBlocks,

  tokens: {
    paragraph: { block: 'paragraph' },
    heading: { block: 'heading', getAttrs: token => ({ level: Number(token.tag.slice(1)) }) },
    blockquote: { block: 'blockquote' },
    hr: { node: 'horizontalRule' },
    hardbreak: { node: 'hardBreak' },
    softbreak: { node: 'hardBreak' },
    rn_blank: { node: 'paragraph' },
    strong: { mark: 'bold' },
    em: { mark: 'italic' },
    s: { mark: 'strike' },
    ins: { mark: 'underline' },
    mark: { mark: 'highlight' },
    sub: { mark: 'subscript' },
    sup: { mark: 'superscript' },
    code_inline: { mark: 'code' },
    link: {
      mark: 'link',
      getAttrs: token => ({
        href: token.attrGet('href'),
        title: token.attrGet('title') || null,
        auto: token.markup === 'linkify'
          || (token.markup === 'autolink' && /^https?:/.test(token.attrGet('href'))),
      }),
    },
  },

  handlers: {
    emoji: (state, token) => state.addText(token.content),
    // Code keeps its content exactly; the default handler drops a newline.
    code_inline: (state, token) => {
      const mark = state.schema.marks.code.create();
      state.openMark(mark);
      state.addText(token.content);
      state.closeMark(mark);
    },
  },

  nodes: {
    text(state, node, parent, index) {
      if (takesInDelimiter(node, parent, index)) {
        state.text(`<${node.text}>`, false);
        return;
      }
      const isTight = node.marks.some(mark => /^(sub|super)script$/.test(mark.type.name));
      if (isTight && state.level !== 'plain') {
        state.text(node.text.replace(/[\\^~\s]/g, '\\$&'), false);
        return;
      }
      if (state.level !== 'encoded' || isTight) {
        state.text(node.text);
        return;
      }
      // `**"a"**b` does not close: the quote mark keeps the stars from
      // touching a word. Spelling the characters around each delimiter as
      // entities puts punctuation on both sides, which always works.
      const characters = Array.from(node.text);
      const last = characters.length - 1;
      const bordersMark = (sibling) => {
        const other = parent.maybeChild(sibling);
        return !!other && !Mark.sameSet(other.marks, node.marks);
      };
      const encoded = characters.map((character, i) => (
        /\S/.test(character)
          && ((i === 0 && bordersMark(index - 1)) || (i === last && bordersMark(index + 1)))
      ));
      const middle = characters.slice(encoded[0] ? 1 : 0, encoded[last] && last ? last : undefined);
      if (encoded[0]) state.text(encodeCharacter(characters[0]), false);
      if (middle.length) state.text(middle.join(''));
      if (encoded[last] && last) state.text(encodeCharacter(characters[last]), false);
    },

    paragraph(state, node, parent, index) {
      // The first line of a quote is where a callout or toggle is named.
      // Empty paragraphs above it are not written.
      const isFirst = parent.content.content.slice(0, index).every(above => !above.childCount
        && above.isTextblock);
      const opensQuote = isFirst && parent.type.name === 'blockquote';
      state.renderText(node, { after: opensQuote ? '> ' : '' });
      state.closeBlock(node);
    },

    heading(state, node) {
      state.write(`${'#'.repeat(node.attrs.level)}${node.childCount ? ' ' : ''}`);
      state.renderText(node, { after: '# ' });
      state.closeBlock(node);
    },

    blockquote(state, node) {
      state.wrapBlock('> ', null, node, () => state.renderContent(node));
    },

    horizontalRule(state, node) {
      state.write('---');
      state.closeBlock(node);
    },

    hardBreak(state, node, parent, index) {
      const { text } = state.inlineContext;
      // Nothing follows, so there is no line to break onto.
      if (!hasContentAfter(parent, index)) return;
      // On an empty line the newline alone would end the paragraph.
      const lineIsEmpty = !text.slice(text.lastIndexOf('\n') + 1).trim();
      state.text(lineIsEmpty ? '\\\n' : '\n', false);
    },

    rawBlock(state, node) {
      state.text(node.textContent, false);
      state.closeBlock(node);
    },
  },

  marks: {
    bold: wrapping('**'),
    italic: wrapping('*'),
    strike: wrapping('~~'),
    underline: wrapping('++'),
    highlight: wrapping('=='),
    subscript: tight('~'),
    superscript: tight('^'),
    code: {
      open: (state, mark, parent, index) => backticks(parent.child(index), false),
      close: (state, mark, parent, index) => backticks(parent.child(index - 1), true),
      escape: false,
    },
    link: {
      open: (state, mark) => (mark.attrs.auto ? '' : '['),
      close: (state, mark) => (mark.attrs.auto
        ? ''
        : `](${linkDestination(mark.attrs.href)}${linkTitle(mark.attrs.title)})`),
      mixable: true,
    },
  },
};
