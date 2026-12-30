/**
 * Emoji by shortcode name. The list is the one the markdown reader uses (see
 * core/markdown/dialect.js), so whatever is offered here is also what
 * `:name:` means in a note.
 */
import shortcodes from 'markdown-it-emoji/lib/data/full.mjs';
import { FUZZY, plain, rank } from './search';

const LIMIT = 40;

/** Better than any `rank`, also after the head start popular ones get. */
const EXACT = -2;

/**
 * Offered before anything is typed, and ahead of matches a little better than
 * theirs: "check" is the check mark, not the checkered flag.
 */
const POPULAR = [
  'smile', 'joy', 'heart', 'thumbsup', 'tada', 'fire', 'pray', 'clap', 'muscle', 'eyes',
  'white_check_mark', 'x', 'warning', 'bulb', 'rocket', 'star', 'thinking', 'cry', 'wave', 'calendar',
];

let index = null;

/** One entry per emoji, since many have several names. Built on first use. */
function entries() {
  if (index) return index;
  const byCharacter = new Map();
  Object.keys(shortcodes).forEach((name) => {
    const character = shortcodes[name];
    const popular = POPULAR.indexOf(name);
    if (!byCharacter.has(character)) {
      byCharacter.set(character, { character, names: [], popular: POPULAR.length });
    }
    const entry = byCharacter.get(character);
    entry.names.push(name);
    if (popular >= 0) entry.popular = popular;
  });
  index = Array.from(byCharacter.values());
  return index;
}

/** The emoji for a shortcode's name, or ''. */
export const emojiNamed = name => (
  Object.prototype.hasOwnProperty.call(shortcodes, name) ? shortcodes[name] : ''
);

/** `[{ name, character }]`, best first. */
export function searchEmoji(text) {
  if (!text.trim()) {
    return POPULAR.map(name => ({ name, character: shortcodes[name] }));
  }
  const query = plain(text);
  if (!query) return [];
  const found = [];
  entries().forEach(({ character, names, popular }) => {
    let best = null;
    names.forEach((name) => {
      const exact = plain(name) === query;
      const score = exact ? EXACT : rank(query, name);
      if ((exact || score >= 0) && (!best || score < best.score)) best = { name, character, popular, score };
    });
    if (best) found.push(popular < POPULAR.length ? { ...best, score: best.score - 1 } : best);
  });
  // With close to two thousand names a guess always finds something, so
  // guesses are only worth showing when nothing really matches.
  const certain = found.filter(({ score }) => score < FUZZY - 1);
  return (certain.length ? certain : found)
    .sort((a, b) => a.score - b.score || a.popular - b.popular || a.name.length - b.name.length)
    .slice(0, LIMIT)
    .map(({ name, character }) => ({ name, character }));
}
