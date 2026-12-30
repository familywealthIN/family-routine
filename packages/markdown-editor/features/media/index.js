/** Images and embeds. */
import { linkDestination, linkTitle } from '../../core/markdown/coreSyntax';
import { escapeMarkdown } from '../../core/markdown/escape';
import { embedTag } from './embeds';
import { readEmbeds } from './embedSyntax';
import { altWithWidth, readImage } from './imageSyntax';
import EmbedOffer from './EmbedOffer.vue';
import MediaBar from './MediaBar.vue';
import MediaCards from './MediaCards.vue';
import { MediaInput } from './MediaInput';
import { EmbedNode, ImageNode } from './nodes';
import './style.css';

const noLinks = { match: () => [] };
const asIs = text => text;
const escapeAlt = text => escapeMarkdown(text, { lineStart: false, linkify: noLinks });

/** Opens a card once the line it is for is there. */
const ask = name => (chain, editor) => chain.command(({ dispatch }) => {
  if (dispatch) Promise.resolve().then(() => editor.emit(name));
  return true;
});

export default {
  name: 'media',

  markdownIt: readEmbeds,

  tokens: {
    image: { node: 'image', getAttrs: readImage },
    rn_embed: { node: 'embed', getAttrs: token => token.meta },
  },

  nodes: {
    image(state, { attrs }) {
      const alt = altWithWidth(attrs.alt, attrs.width, state.level === 'plain' ? asIs : escapeAlt);
      state.text(`![${alt}](${linkDestination(attrs.src)}${linkTitle(attrs.title)})`, false);
    },
    embed(state, node) {
      state.text(node.attrs.source || embedTag(node.attrs), false);
      state.closeBlock(node);
    },
  },

  extensions: context => [ImageNode, EmbedNode, MediaInput.configure({ context })],

  ui: [MediaBar, MediaCards, EmbedOffer],

  blocks: [
    {
      id: 'image',
      title: 'Image',
      hint: 'A picture from the web',
      icon: 'image',
      keywords: ['picture', 'photo', 'gif', 'media'],
      markdown: '![]()',
      group: 'Media',
      order: 90,
      command: ask('openImage'),
    },
    {
      id: 'embed',
      title: 'Embed',
      hint: 'Video, music, documents and maps',
      icon: 'smart_display',
      keywords: ['video', 'youtube', 'vimeo', 'loom', 'spotify', 'figma', 'codepen', 'drive',
        'document', 'sheet', 'map', 'calendar', 'iframe'],
      group: 'Media',
      order: 91,
      matches: node => node.type.name === 'embed',
      command: ask('openEmbed'),
    },
  ],
};
