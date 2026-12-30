import { cellBreaks } from './syntax';
import './style.css';

export default {
  name: 'table',

  markdownIt: cellBreaks,

  /** The box that a wide table scrolls in; the editor has the same one. */
  markdownItView(md) {
    md.renderer.rules.table_open = () => '<div class="rn-md-table"><table>\n';
    md.renderer.rules.table_close = () => '</table></div>\n';
  },
};
