/**
 * Embeds in markdown: the `<iframe>` code of a page on the web, as text. HTML
 * is off, so these rules pick the code out themselves, and what is drawn is a
 * frame of our own that takes the address, title and size from it. Any other
 * code stays the text it is.
 */
import { embedTitle, findIframes, isKnownSite } from './embeds';

/**
 * Never `allow-modals`: Capacitor answers some prompts with the app's cookies.
 * Never `allow-top-navigation`: a page would take the app away with it.
 */
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation allow-popups allow-popups-to-escape-sandbox';
const FEATURES = 'encrypted-media; picture-in-picture; fullscreen';

/** The attributes of our frame for an embed. The address last, as it loads the page. */
export const frameAttributes = ({ src, title }) => ({
  sandbox: SANDBOX,
  // For the "copy" buttons of the sites we know; no other gets the clipboard.
  allow: isKnownSite(src) ? `${FEATURES}; clipboard-write` : FEATURES,
  allowfullscreen: '',
  loading: 'lazy',
  referrerpolicy: 'strict-origin-when-cross-origin',
  title: embedTitle({ src, title }),
  src,
});

/** On the box around the frame. `data-no-edit`: a click here is not on text. */
export const BOX_ATTRIBUTES = {
  class: 'rn-md-embed', 'data-testid': 'markdown-embed', 'data-no-edit': '',
};

/**
 * The shape of the box: that of the two sizes, so it scales with the text's
 * width; the height alone, as for a music player; or 16:9, from style.css.
 */
export function embedStyle({ width, height }) {
  if (width && height) return `padding-top: ${(height / width * 100).toFixed(2)}%`;
  return height ? `height: ${height}px; padding-top: 0` : '';
}

/** Where the code that the `length` backticks before `from` open ends, or 0. */
function codeEnd(text, length, from) {
  const ticks = /`+/g;
  ticks.lastIndex = from;
  let run = ticks.exec(text);
  while (run && run[0].length !== length) run = ticks.exec(text);
  return run ? ticks.lastIndex : 0;
}

/** The allowed iframes in `text` that are not in code or escaped. */
export function embedsIn(text) {
  const frames = findIframes(text);
  const found = [];
  const mark = /\\[^]|`+|<iframe\b/gi;
  for (let match = mark.exec(text); match; match = mark.exec(text)) {
    const { 0: [first, second], index } = match;
    if (first === '`') {
      mark.lastIndex = codeEnd(text, match[0].length, mark.lastIndex) || mark.lastIndex;
    } else if (first === '<' && second) {
      const frame = frames.find(each => each.index === index);
      if (frame && frame.src) {
        found.push(frame);
        mark.lastIndex = index + frame.source.length;
      }
    }
  }
  return found;
}

function embedToken(state, frame) {
  const token = new state.Token('rn_embed', 'iframe', 0);
  token.block = true;
  token.meta = {
    src: frame.src,
    title: frame.title || null,
    width: frame.width || null,
    height: frame.height || null,
    source: frame.source,
  };
  return token;
}

/** Block rule: embed code that has its lines to itself. */
function embedBlock(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const start = state.bMarks[startLine] + state.tShift[startLine];
  if (!/^<iframe\b/i.test(state.src.slice(start, start + 8))) return false;
  let end = startLine + 1;
  while (end < endLine && !state.isEmpty(end) && state.sCount[end] >= state.blkIndent) end += 1;
  const text = state.getLines(startLine, end, state.blkIndent, false).trim();
  const [frame] = embedsIn(text);
  if (!frame || frame.index || /^[^\S\n]*\S/.test(text.slice(frame.source.length))) return false;
  if (silent) return true;
  const token = embedToken(state, frame);
  token.level = state.level;
  state.line = startLine + frame.source.split('\n').length;
  token.map = [startLine, state.line];
  state.tokens.push(token);
  return true;
}

/** `[open, inline, close]` of a paragraph as the paragraphs and embeds in it. */
function splitParagraph(state, [open, inline, close]) {
  const frames = embedsIn(inline.content);
  if (!frames.length) return [open, inline, close];
  const parts = [];
  const copy = (token, changes) => Object.assign(new state.Token(), token, { map: null }, changes);
  const addText = (from, to) => {
    const content = inline.content.slice(from, to).trim();
    if (content) parts.push(copy(open), copy(inline, { content, children: [] }), copy(close));
  };
  let at = 0;
  frames.forEach((frame) => {
    addText(at, frame.index);
    parts.push(Object.assign(embedToken(state, frame), { level: open.level }));
    at = frame.index + frame.source.length;
  });
  addText(at);
  // One stretch of source: only the first of what it became says where it is.
  parts[0].map = open.map;
  return parts;
}

/** Core rule: embed code in the middle of a paragraph takes it apart. */
function embedsInParagraphs(state) {
  if (!/<iframe\b/i.test(state.src)) return;
  const tokens = [];
  for (let i = 0; i < state.tokens.length; i += 1) {
    if (state.tokens[i].type === 'paragraph_open') {
      tokens.push(...splitParagraph(state, state.tokens.slice(i, i + 3)));
      i += 2;
    } else {
      tokens.push(state.tokens[i]);
    }
  }
  state.tokens = tokens;
}

/** markdown-it plugin for the editor and the view. */
export function readEmbeds(md) {
  md.block.ruler.before('heading', 'rn_embed', embedBlock, { alt: ['paragraph', 'blockquote'] });
  md.core.ruler.after('block', 'rn_embeds', embedsInParagraphs);
}

/** markdown-it plugin for the view. */
export function renderEmbeds(md) {
  const { escapeHtml } = md.utils;
  const print = attributes => Object.keys(attributes)
    .map(name => (attributes[name] === '' ? ` ${name}` : ` ${name}="${escapeHtml(attributes[name])}"`))
    .join('');
  md.renderer.rules.rn_embed = (tokens, index) => {
    const { meta } = tokens[index];
    const style = embedStyle(meta);
    const box = { ...BOX_ATTRIBUTES, ...(style ? { style } : {}) };
    return `<div${print(box)}><iframe${print(frameAttributes(meta))}></iframe></div>\n`;
  };
}
