/**
 * The markdown the app writes and reads, as one markdown-it setup shared by
 * the editor (which parses with it) and MarkdownView (which renders with it),
 * so a description cannot look one way while editing and another when read.
 *
 * `html` is always off. Everything rendered here is user text, and that switch
 * is what keeps it from injecting markup into the page. Never turn it on.
 */
import MarkdownIt from 'markdown-it';
import { bare as emoji } from 'markdown-it-emoji';
import emojiShortcodes from 'markdown-it-emoji/lib/data/full.mjs';
import footnote from 'markdown-it-footnote';
import deflist from 'markdown-it-deflist';
import abbreviation from 'markdown-it-abbr';
import insert from 'markdown-it-ins';
import mark from 'markdown-it-mark';
import subscript from 'markdown-it-sub';
import superscript from 'markdown-it-sup';
import { blankParagraphs } from './blankParagraphs';

const OPTIONS = {
  html: false,
  // A single newline is a line break, as the app has always rendered it.
  breaks: true,
  linkify: true,
  // Off so that what is typed is what is shown: no "smart" quotes or dashes
  // appearing in the preview that were never in the editor.
  typographer: false,
};

function createBase() {
  return new MarkdownIt(OPTIONS)
    .use(insert)
    .use(mark)
    .use(subscript)
    .use(superscript)
    // Shortcodes only. The `:)` style shortcuts would rewrite plain text.
    .use(emoji, { defs: emojiShortcodes, shortcuts: {} });
}

/** For the editor: only syntax the editor has a node or a mark for. */
export function createEditorDialect(dialect) {
  const md = createBase().use(blankParagraphs, { nestedOnly: true });
  dialect.markdownIt.forEach(plugin => plugin(md));
  dialect.markdownItEditor.forEach(plugin => plugin(md));
  return md;
}

/**
 * For reading. Footnotes, definition lists and abbreviations still render
 * here; in the editor they stay the plain text they were written as.
 */
export function createViewDialect(dialect) {
  const md = createBase()
    .use(footnote)
    .use(deflist)
    .use(abbreviation)
    .use(blankParagraphs);
  dialect.markdownIt.forEach(plugin => plugin(md));
  dialect.markdownItView.forEach(plugin => plugin(md));
  return md;
}
