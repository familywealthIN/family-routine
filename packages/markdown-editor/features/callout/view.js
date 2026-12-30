import { markedQuotes } from '../../core/markdown/markedQuotes';
import { kindOf, readKind } from './kinds';
import './style.css';

export default {
  name: 'callout',

  markdownIt(md) {
    markedQuotes(md, {
      name: 'callout',
      read: (line) => {
        const kind = readKind(line);
        return kind && { meta: { kind: kind.id } };
      },
    });
  },

  markdownItView(md) {
    md.renderer.rules.callout_open = (tokens, index) => {
      const { id, title, icon } = kindOf(tokens[index].meta.kind);
      // An empty callout keeps the height of the line it has in the editor.
      const line = tokens[index + 1].type === 'callout_close' ? '<p class="rn-md-blank"><br></p>\n' : '';
      return `<div class="rn-md-callout rn-md-callout--${id}" data-callout="${id}" role="note" aria-label="${title}">`
        + `<span class="rn-md-callout__icon" aria-hidden="true"><span class="rn-md-icon">${icon}</span></span>`
        + `<div class="rn-md-callout__body">\n${line}`;
    };
    md.renderer.rules.callout_close = () => '</div></div>\n';
  },
};
