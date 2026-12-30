/** What the look of a piece of HTML says about its meaning. */

/**
 * The inline styles as written. Not `element.style`: browsers leave out what
 * they do not know, such as the `mso-list` Word keeps its lists in.
 */
export function styleOf(element) {
  const styles = {};
  (element.getAttribute('style') || '').split(';').forEach((rule) => {
    const at = rule.indexOf(':');
    if (at > 0) styles[rule.slice(0, at).trim().toLowerCase()] = rule.slice(at + 1).trim().toLowerCase();
  });
  return styles;
}

const MARK_OF = {
  B: 'bold',
  STRONG: 'bold',
  I: 'italic',
  EM: 'italic',
  U: 'underline',
  INS: 'underline',
  S: 'strike',
  STRIKE: 'strike',
  DEL: 'strike',
  CODE: 'code',
  KBD: 'code',
  SAMP: 'code',
  TT: 'code',
  MARK: 'highlight',
  SUB: 'subscript',
  SUP: 'superscript',
};

/** Marks to the elements they are written as, innermost first. */
export const TAG_OF = {
  code: 'code',
  subscript: 'sub',
  superscript: 'sup',
  strike: 's',
  underline: 'u',
  highlight: 'mark',
  italic: 'em',
  bold: 'strong',
};

const isBold = weight => /^bold/.test(weight) || parseInt(weight, 10) >= 600;

/**
 * Chrome wraps copied words in the look of the page around them. In a word
 * out of a heading, bold is the heading's and says nothing about the word.
 */
const isPageLook = style => /^inline\s*!important/.test(style.display || '') && 'float' in style;

/** `marks` with those `element` adds, or takes away, by its tag and style. */
export function marksOf(element, style, marks) {
  const next = { ...marks };
  const byTag = MARK_OF[element.nodeName.toUpperCase()];
  if (byTag) next[byTag] = true;
  if (isPageLook(style)) return next;

  const { 'font-weight': weight, 'font-style': slant, 'vertical-align': height } = style;
  if (weight && weight !== 'inherit') next.bold = isBold(weight);
  if (slant && slant !== 'inherit') next.italic = /^(italic|oblique)/.test(slant);
  const decoration = style['text-decoration'] || style['text-decoration-line'] || '';
  if (/underline/.test(decoration)) next.underline = true;
  else if (decoration && byTag === 'underline') next.underline = marks.underline;
  if (/line-through/.test(decoration)) next.strike = true;
  if (height === 'super') next.superscript = true;
  if (height === 'sub') next.subscript = true;
  // How Google Docs shows code in a line.
  if (/^["']?roboto mono/.test(style['font-family'] || '')) next.code = true;
  return next;
}
