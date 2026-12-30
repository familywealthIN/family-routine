/** The three menus: the character that asks for each, what it lists and does. */
import { canHoldBlocks, insertBlock } from '../../core/blocks';
import { formatShortcut } from '../../core/ui';
import { formatDate, suggestDates } from './dates';
import { searchEmoji } from './emoji';
import { plain, rank } from './search';

/** The line start or a space; for the inline ones an opening bracket or quote too. */
const SPACE = /\s/;
const SPACE_OR_OPENING = /[\s([{"'“‘]/;
/** Emoji are also typed right after one another: the end of an emoji's code. */
const SPACE_OPENING_OR_EMOJI = /[\s([{"'“‘\udc00-\udfff️]/;

function searchBlocks(text, { blocks, isTouch }) {
  const query = plain(text);
  const row = block => ({
    id: block.id,
    title: block.title,
    hint: block.hint,
    icon: block.icon,
    glyph: block.glyph,
    shortcut: block.markdown || (isTouch ? '' : formatShortcut(block.shortcut)),
    block,
  });
  if (query) {
    return blocks
      .map(block => ({ block, score: rank(query, block.title, block.keywords) }))
      .filter(({ score }) => score >= 0)
      .sort((a, b) => a.score - b.score || a.block.order - b.block.order)
      .map(({ block }) => row(block));
  }
  if (text) return [];
  // Together by group, the groups in the order their first block comes.
  const groups = Array.from(new Set(blocks.map(({ group }) => group)));
  return groups.reduce((rows, group) => rows.concat(
    blocks.filter(block => block.group === group).map(block => ({ ...row(block), group })),
  ), []);
}

/** Puts `text` in place of what was typed. */
const insertText = (editor, text, { from, to }) => editor.chain()
  .focus()
  .command(({ tr }) => {
    tr.insertText(text, from, to);
    return true;
  })
  .scrollIntoView()
  .run();

/**
 * Each menu: `after` is what may come before its character, `oneWord` ends it
 * at a space, and `quiet` keeps it out of sight until something matches.
 */
export const createMenus = context => ({
  blocks: {
    label: 'Blocks',
    char: '/',
    after: SPACE,
    allowed: canHoldBlocks,
    search: query => searchBlocks(query, context),
    pick: (editor, { block }, { from, to }) => (
      insertBlock(editor, block, { range: from < to ? { from, to } : null })
    ),
  },
  emoji: {
    label: 'Emoji',
    char: ':',
    after: SPACE_OPENING_OR_EMOJI,
    oneWord: true,
    quiet: true,
    allowed: () => true,
    /** Two letters at least, so ":)" and ":D" stay what they are. */
    search: (query, opened) => (opened || /^([a-z]{2}|[+-]1)/i.test(query) ? searchEmoji(query) : [])
      .map(({ name, character }) => ({
        id: name, title: name.replace(/_/g, ' '), glyph: character, text: character,
      })),
    pick: (editor, { text }, range) => insertText(editor, text, range),
  },
  dates: {
    label: 'Dates',
    char: '@',
    after: SPACE_OR_OPENING,
    quiet: true,
    allowed: () => true,
    /** `context.now` lets a test choose the day. */
    search: query => suggestDates(query, context.now ? context.now() : new Date())
      .map(({ title, note, date }) => ({
        id: title, title, shortcut: note, text: formatDate(date),
      })),
    pick: (editor, { text }, range) => insertText(editor, text, range),
  },
});
