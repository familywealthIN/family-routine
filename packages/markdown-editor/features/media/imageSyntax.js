/**
 * Images in markdown: `![alt](address "title")`, with an optional width in
 * pixels at the end of the alt text, `![alt|300](address)`. Other renderers
 * show the picture at its own size.
 */

/** Two digits at least, so that "3|2" is still just what someone wrote. */
const WIDTH = /\|([1-9]\d{1,3})$/;

export const isWidth = width => WIDTH.test(`|${width}`);

/** What the alt text of an image says, without its formatting. */
const plainText = tokens => (tokens || []).map(({ type, content, children }) => {
  if (type === 'image') return plainText(children);
  if (type === 'softbreak' || type === 'hardbreak') return ' ';
  return content || '';
}).join('');

/** An image token as `{ src, alt, title, width }`; null for what is not there. */
export function readImage(token) {
  const parts = token.children || [];
  const last = parts[parts.length - 1];
  // A pipe that was escaped, or spelled as an entity, is a token of its own.
  const width = last && last.type === 'text' && WIDTH.exec(last.content);
  const alt = plainText(parts);
  return {
    src: token.attrGet('src') || '',
    alt: width ? alt.slice(0, -width[0].length) : alt,
    title: token.attrGet('title') || null,
    width: width ? Number(width[1]) : null,
  };
}

/**
 * `text` as the alt of an image `width` wide. `escape` is for its characters.
 * The entity, unlike a backslash, also survives in a table cell, where a
 * backslash before a pipe already means something.
 */
export function altWithWidth(text, width, escape) {
  if (width) return `${escape(text)}|${width}`;
  const looksWide = WIDTH.exec(text);
  return looksWide
    ? `${escape(text.slice(0, looksWide.index))}&#124;${looksWide[1]}`
    : escape(text);
}

/** The attributes of the `<img>`, the same in the view and the editor. */
export const imageAttributes = ({
  src, alt, title, width,
}) => ({
  src, alt, ...(title ? { title } : {}), ...(width ? { width: String(width) } : {}),
});

/** markdown-it plugin for the view. */
export function renderImages(md) {
  const { escapeHtml } = md.utils;
  md.renderer.rules.image = (tokens, index) => {
    const attributes = imageAttributes(readImage(tokens[index]));
    const html = Object.keys(attributes).map(name => ` ${name}="${escapeHtml(attributes[name])}"`).join('');
    return `<span class="rn-md-image"><img${html}></span>`;
  };
}
