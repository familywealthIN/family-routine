/** Formatting and links: the bar over a selection, link cards, typed markdown. */
import FormatBar from './FormatBar.vue';
import { Formatting } from './FormattingExtension';
import LinkCards from './LinkCards.vue';
import { PlainUrls, plainUrlSyntax } from './plainUrls';
import './style.css';

export default {
  name: 'toolbar',
  ...plainUrlSyntax,
  extensions: () => [Formatting, PlainUrls],
  ui: [FormatBar, LinkCards],
};
