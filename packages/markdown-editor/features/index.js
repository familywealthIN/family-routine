/** Everything the editor can do. Order matters only between equal priorities. */
import lists from './lists';
import callout from './callout';
import toggle from './toggle';
import code from './code';
import table from './table';
import media from './media';
import slash from './slash';
import toolbar from './toolbar';
import blocks from './blocks';
import clipboard from './clipboard';
import touchbar from './touchbar';

export default [
  lists, callout, toggle, code, table, media,
  slash, toolbar, blocks, clipboard, touchbar,
];
