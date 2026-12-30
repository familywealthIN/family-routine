/**
 * Quotes that are something else, named on their first line as GitHub does it:
 * `> [!NOTE]`. A renderer that does not know the name shows a quote.
 */

/**
 * markdown-it plugin. Turns the quotes whose first line `read` recognises into
 * `<name>_open` and `<name>_close` tokens.
 *
 * `read(line)` returns null, or `{ meta, title }`: `meta` goes on the opening
 * token, and `title`, when it is a string, becomes a line of its own
 * (`<name>_title_open`, its inline content, `<name>_title_close`).
 */
export function markedQuotes(md, { name, read }) {
  const token = (state, type, nesting, level, map) => Object.assign(
    new state.Token(`${name}_${type}`, 'div', nesting), { block: true, level, map },
  );

  md.core.ruler.after('block', `rn_${name}`, (state) => {
    if (state.inlineMode) return;
    const out = [];
    /** For each quote that is open here, whether it is one of ours. */
    const open = [];
    for (let i = 0; i < state.tokens.length; i += 1) {
      const current = state.tokens[i];
      const inline = state.tokens[i + 2];
      const isNamed = current.type === 'blockquote_open'
        && state.tokens[i + 1].type === 'paragraph_open';
      const [line, ...rest] = isNamed ? inline.content.split('\n') : [];
      const found = isNamed ? read(line) : null;

      if (current.type === 'blockquote_open') open.push(!!found);
      const isOurs = current.type === 'blockquote_close' ? open.pop() : !!found;
      out.push(isOurs
        ? token(state, found ? 'open' : 'close', current.nesting, current.level, current.map)
        : current);

      if (found) {
        out[out.length - 1].meta = found.meta;
        const [first, last] = inline.map;
        if (typeof found.title === 'string') {
          const title = new state.Token('inline', '', 0);
          Object.assign(title, {
            block: true, content: found.title, children: [], level: inline.level, map: [first, first + 1],
          });
          out.push(
            token(state, 'title_open', 1, current.level + 1, [first, first + 1]),
            title,
            token(state, 'title_close', -1, current.level + 1, null),
          );
        }
        // What is left of the first paragraph is the start of the body.
        if (rest.length) {
          inline.content = rest.join('\n').trim();
          inline.map = [first + 1, last];
          state.tokens[i + 1].map = inline.map;
        } else {
          i += 3;
        }
      }
    }
    state.tokens = out;
  });
}

/**
 * Whether `node` can be written on the line right below the name. Other blocks
 * get a blank line first, and so does text that would turn the name above it
 * into a heading or a table.
 */
export const canFollowMarker = node => node.type.name === 'paragraph'
  && !/^\s*[-=:|]/.test(node.textContent);
