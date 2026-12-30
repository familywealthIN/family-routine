/** Finds things by name, best match first. Shared by the blocks and the emoji. */

/** Lower case, with `_` and `-` between words read as spaces. */
export const plain = text => String(text)
  .toLowerCase()
  .replace(/^\s+|[\s_-]+$/g, '')
  .replace(/([^\s_-])[\s_-]+/g, '$1 ');

const squash = text => text.replace(/ /g, '');

/** How far apart `letters` lie in `text`, in order, from the start of a word; -1 if they do not. */
function spread(letters, text) {
  let best = -1;
  for (let start = 0; start < text.length; start += 1) {
    const startsWord = start === 0 || text[start - 1] === ' ';
    if (startsWord && text[start] === letters[0]) {
      let at = start;
      for (let i = 1; i < letters.length && at >= 0; i += 1) at = text.indexOf(letters[i], at + 1);
      if (at >= 0 && (best < 0 || at - start < best)) best = at - start;
    }
  }
  return best;
}

/** Ranks from FUZZY up are guesses: the right letters, but not the start of any word. */
export const FUZZY = 10;

/**
 * How well `query` (already `plain`) names something: 0 is best, -1 is not at
 * all. The start of the title, then of a word in it, then of a keyword, then
 * the letters in order.
 */
export function rank(query, title, keywords = []) {
  const name = plain(title);
  // "todo" is how people write "To-do", and "thumbs up" names thumbsup.
  if (name.startsWith(query) || squash(name).startsWith(squash(query))) return 0;
  if (name.includes(` ${query}`)) return 1;
  const others = keywords.map(plain);
  if (others.some(keyword => keyword.startsWith(query))) return 2;
  if (query.includes(' ')) {
    const words = `${name} ${others.join(' ')}`.split(' ');
    return query.split(' ').every(part => words.some(word => word.startsWith(part))) ? 3 : -1;
  }
  const distance = spread(query, name);
  return distance < 0 ? -1 : FUZZY + distance;
}
