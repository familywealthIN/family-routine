/**
 * Backslash-escaping for text that would otherwise read as markdown. Only
 * used on a block that needs it (see serializer.js), so it can be thorough
 * without littering ordinary sentences with backslashes.
 */

const INLINE = /[\\`*~^[\]_<]|\+\+|==|:(?=[\w+-]+:)|&(?=#?\w+;)/g;

function escapeInline(text) {
  return text.replace(INLINE, (match, index) => {
    if (match === '_' && /\w/.test(text[index - 1] || '') && /\w/.test(text[index + 1] || '')) {
      return match;
    }
    return match.length > 1 ? match.replace(/./g, '\\$&') : `\\${match}`;
  });
}

/** Block markers only mean something at the start of a line. */
function escapeLineStart(line) {
  return line
    .replace(/^(\s*)([#>|=+-]|:(?=-))/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');
}

/**
 * @param {string} text
 * @param {boolean} options.lineStart  whether `text` begins a line
 * @param {object} options.linkify     the dialect's linkify-it: a bare URL is
 *   left alone, since a backslash in the middle of one cuts the link short
 */
export function escapeMarkdown(text, { lineStart, linkify }) {
  let out = '';
  let from = 0;
  (linkify.match(text) || []).forEach((url) => {
    out += escapeInline(text.slice(from, url.index)) + text.slice(url.index, url.lastIndex);
    from = url.lastIndex;
  });
  out += escapeInline(text.slice(from));
  // `## Title ##` loses its closing hashes.
  out = out.replace(/(^|\s)(#+\s*)$/, '$1\\$2');
  return out
    .split('\n')
    .map((line, i) => (i || lineStart ? escapeLineStart(line) : line))
    .join('\n');
}

/** A character spelled so it can sit beside `**` without breaking it. */
export function encodeCharacter(character) {
  return `&#${character.codePointAt(0)};`;
}
