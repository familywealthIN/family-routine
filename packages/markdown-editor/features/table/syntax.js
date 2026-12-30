/**
 * What a table cell may hold beyond a line of text: `<br>`, the one way to
 * write a line break in a table row. HTML is off, so only the tag itself is
 * known, and only in here.
 */
const BREAK = /<br\s*\/?>/i;

/** The pieces of a text token, with a `hardbreak` token for each `<br>`. */
function splitBreaks(text, Token) {
  const parts = text.content.split(BREAK);
  if (parts.length === 1) return [text];
  return parts.reduce((all, content, index) => {
    if (index) {
      const lineBreak = new Token('hardbreak', 'br', 0);
      lineBreak.level = text.level;
      all.push(lineBreak);
    }
    if (content) {
      const piece = new Token('text', '', 0);
      piece.content = content;
      piece.level = text.level;
      all.push(piece);
    }
    return all;
  }, []);
}

/**
 * markdown-it plugin. Runs before escaped characters are joined to the text
 * around them, so `\<br>` and `&lt;br>` are still told apart from the tag, and
 * looks at text only, so code keeps it as written.
 */
export function cellBreaks(md) {
  md.core.ruler.after('inline', 'rn_cell_breaks', (state) => {
    state.tokens.forEach((token, index) => {
      // A single line read by itself, with `parseInline`, has nothing before it.
      const parent = state.tokens[index - 1];
      if (token.type !== 'inline' || !parent || !/^t[hd]_open$/.test(parent.type)) return;
      token.children = token.children.reduce((all, child) => all.concat(
        child.type === 'text' ? splitBreaks(child, state.Token) : child,
      ), []);
    });
  });
}
