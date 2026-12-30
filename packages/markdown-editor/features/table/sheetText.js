/**
 * Cells as text, the way spreadsheets put them on the clipboard: a tab between
 * cells, a line for each row, and quotes around a cell that has either in it.
 */

const quoted = text => (/["\t\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

export const writeSheet = rows => rows.map(cells => cells.map(quoted).join('\t')).join('\n');

/** One cell from the start of `text`, and how much of it that took. */
function readCell(text) {
  const inQuotes = /^"((?:[^"]|"")*)"(?=[\t\n]|$)/.exec(text);
  if (inQuotes) return [inQuotes[1].replace(/""/g, '"'), inQuotes[0].length];
  const [plain] = /^[^\t\n]*/.exec(text);
  return [plain, plain.length];
}

/** The rows of `text`, each a list of strings. */
export function readSheet(text) {
  const source = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows = [[]];
  let at = 0;
  while (at <= source.length) {
    const [cell, size] = readCell(source.slice(at));
    rows[rows.length - 1].push(cell);
    at += size;
    if (source[at] === '\n') rows.push([]);
    at += 1;
  }
  return rows;
}

/**
 * Whether `rows` are surely cells and not text that has tabs in it, such as
 * code: at least two rows, all as wide, and something in the first column.
 */
export const looksLikeSheet = rows => rows.length > 1 && rows[0].length > 1
  && rows.every(cells => cells.length === rows[0].length)
  && rows.some(([first]) => first.trim());
