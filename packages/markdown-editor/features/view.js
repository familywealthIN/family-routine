/**
 * The read-only side of the features that have one, for MarkdownView. Kept
 * apart so a page that shows markdown does not load the editor.
 */
import lists from './lists/view';
import callout from './callout/view';
import toggle from './toggle/view';
import code from './code/view';
import table from './table/view';
import media from './media/view';

export default [lists, callout, toggle, code, table, media];
