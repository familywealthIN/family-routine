/**
 * Whether plain text was written as markdown. It has to be sure: text that is
 * not, read as if it were, loses its stars and its line breaks.
 */

const FENCE = /^ {0,3}(```|~~~)/m;
const HEADING = /^ {0,3}#{1,6} +\S/;
const TODO = /^\s*[-*+] \[[ xX]\]( |$)/m;
const QUOTE = /^ {0,3}>+ ?\S/m;
const LINK = /!?\[[^\]\n]*\]\((?:https?:|mailto:|tel:|\/|#|<)[^)\n]*\)/;
const BOLD = /(^|[^\w*])\*\*(?=[^\s*])[^\n]*?[^\s*]\*\*(?![\w*])/;
/** Not `__init__`, which is a name in Python. */
const UNDERLINED = /(^|[^\w.])__(?![a-z\d_]+__)(?=[^\s_])[^\n]*?[^\s_]__(?!\w)/;
const STRIKE = /(^|[^\w~])~~(?=[^\s~])[^\n]*?[^\s~]~~(?![\w~])/;
const INLINE_CODE = /(^|[\s(])`[^`\n]+`(?=[\s.,;:!?)]|$)/;

/** The row of dashes below the header of a table, without the spaces around it. */
const TABLE_RULE = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

/** A line that is no prose: the `#` above it starts a comment. */
const CODE_LINE = /^\s*(\$ |[\w.-]+=|(sudo|cd|ls|npm|npx|yarn|pnpm|git|pip|brew|docker|curl|echo|export|import|from|def|class|if|for|return|apt|apt-get|make|mkdir|rm|cp|mv|set|source)\b(?!.*[.!?]$))|[;{}\\]\s*$|^\s*[\w.]+\(.*\)\s*$/;

function hasHeading(lines) {
  return lines.some((line, index) => {
    if (!HEADING.test(line)) return false;
    const next = lines.slice(index + 1).find(each => each.trim());
    return !next || HEADING.test(next) || !CODE_LINE.test(next);
  });
}

const hasTable = lines => lines.some((line, index) => (
  index > 0 && lines[index - 1].includes('|') && TABLE_RULE.test(line.trim())
));

function hasList(lines) {
  if (lines.some(line => /^\s*[-*] +\S/.test(line))) return true;
  if (lines.filter(line => /^\s*\+ +\S/.test(line)).length > 1) return true;
  const numbers = lines.map(line => /^\s*(\d{1,3})[.)] +\S/.exec(line)).filter(Boolean);
  return numbers.length > 1 || (numbers.length === 1 && Number(numbers[0][1]) === 1);
}

/**
 * `inline: false` does not count single backticks, which programs are full of
 * as well.
 */
export function looksLikeMarkdown(text, { inline = true } = {}) {
  if (FENCE.test(text)) return true;
  // A comment block of a program, with a star before each line.
  if (/^\s*\/\*/.test(text)) return false;
  if ([TODO, QUOTE, LINK, BOLD, UNDERLINED, STRIKE].some(each => each.test(text))) return true;
  if (inline && INLINE_CODE.test(text)) return true;
  const lines = text.split('\n');
  return hasTable(lines) || hasHeading(lines) || hasList(lines);
}
