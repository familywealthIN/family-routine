/**
 * Blank lines the writer added on purpose.
 *
 * Markdown folds any number of blank lines into one paragraph break, so an
 * empty line made with Enter would vanish on the next open. One blank line is
 * still an ordinary break; every two beyond it stand for one empty paragraph.
 * The editor writes them that way and both readers turn them back.
 */

const BLANK = /^\s*$/;
// Inside a quote, a blank line still carries its `>`.
const BLANK_NESTED = /^[\s>]*$/;

/** Blank lines directly above `line`, not counting above `floor`. */
export function blankLinesAbove(lines, line, floor = 0, blank = BLANK) {
  let count = 0;
  while (line - count - 1 >= floor && blank.test(lines[line - count - 1])) count += 1;
  return count;
}

/** How many empty paragraphs `blankLines` stand for. */
export function emptyParagraphs(blankLines, atStart) {
  return Math.floor(atStart ? blankLines / 2 : Math.max(0, blankLines - 1) / 2);
}

/** The newlines that write `empties` empty paragraphs between two blocks. */
export function gapFor(empties, atStart) {
  return '\n'.repeat(2 * empties + (atStart ? 0 : 2));
}

// Rows and items are parts of a block, not blocks with a gap above them.
const NOT_BLOCKS = /^(inline|list_item_open|t(head|body|r|h|d)_open|d[td]_open)$/;

/**
 * markdown-it plugin: makes the empty paragraphs real tokens (`rn_blank`).
 * The editor's parser counts the top-level ones itself, so it can keep the
 * gap's source; it asks for the nested ones only.
 */
export function blankParagraphs(md, { nestedOnly = false } = {}) {
  md.core.ruler.after('block', 'rn_blank_paragraphs', (state) => {
    if (state.inlineMode) return;
    const lines = state.src.split('\n');
    const out = [];
    const parents = [{ start: 0, floor: 0, children: 0 }];
    state.tokens.forEach((token) => {
      const parent = parents[parents.length - 1];
      if (token.nesting >= 0 && token.map && !NOT_BLOCKS.test(token.type)) {
        const nested = parents.length > 1;
        const atStart = parent.children === 0;
        if (nested ? !atStart : !nestedOnly) {
          const above = blankLinesAbove(
            lines, token.map[0], parent.floor, nested ? BLANK_NESTED : BLANK,
          );
          for (let i = emptyParagraphs(above, atStart); i > 0; i -= 1) {
            const blank = new state.Token('rn_blank', 'p', 0);
            blank.block = true;
            blank.level = token.level;
            out.push(blank);
          }
        }
        parent.children += 1;
        // The `>` of an empty quote is no blank line for what comes below it.
        if (token.type === 'blockquote_open') {
          parents.forEach((each) => { each.floor = token.map[0] + 1; });
        }
      }
      if (token.nesting > 0) {
        const start = token.map ? token.map[0] : parent.start;
        parents.push({ start, floor: start, children: 0 });
      } else if (token.nesting < 0 && parents.length > 1) {
        parents.pop();
      }
      out.push(token);
    });
    state.tokens = out;
  });
  md.renderer.rules.rn_blank = () => '<p class="rn-md-blank"><br></p>\n';
}
