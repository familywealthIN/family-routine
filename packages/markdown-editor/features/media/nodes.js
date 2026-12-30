/** The `image` and `embed` nodes. */
import { Node } from '@tiptap/core';
import { allowedEmbedSrc, isKnownSite } from './embeds';
import { createEmbedView } from './embedView';
import { imageAttributes, isWidth } from './imageSyntax';
import { createImageView } from './imageView';
import { toPictureAddress } from './pictureAddress';

const oneLine = text => (text || '').replace(/\s+/g, ' ').trim();
const pixels = (element, name) => {
  const value = element.getAttribute(name);
  return isWidth(value) ? Number(value) : null;
};

export const ImageNode = Node.create({
  name: 'image',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,

  addAttributes: () => ({
    src: { default: '' },
    alt: { default: '' },
    title: { default: null },
    width: { default: null },
  }),

  parseHTML() {
    const read = (element, src) => ({
      src,
      alt: oneLine(element.getAttribute('alt')),
      title: oneLine(element.getAttribute('title')) || null,
    });
    const { md } = this.editor && this.editor.markdown ? this.editor.markdown : {};
    return [
      {
        // Our own, on its way from one place to another: all of it.
        tag: 'img[data-rn-image]',
        getAttrs: (element) => {
          const src = element.getAttribute('src') || '';
          return (!md || md.validateLink(src)) && { ...read(element, src), width: pixels(element, 'width') };
        },
      },
      {
        // From a page. Only by address: never the picture itself as text.
        tag: 'img[src]',
        getAttrs: (element) => {
          const src = toPictureAddress(element.getAttribute('src'));
          return !!src && read(element, src);
        },
      },
    ];
  },

  renderHTML: ({ node }) => ['img', { ...imageAttributes(node.attrs), 'data-rn-image': '' }],

  addNodeView: () => createImageView,
});

export const EmbedNode = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes: () => ({
    src: { default: '' },
    title: { default: null },
    /** In pixels; null for the usual shape. See `embedStyle`. */
    width: { default: null },
    height: { default: null },
    /** The code as it was found, written back until the embed is changed. */
    source: { default: null, rendered: false },
  }),

  parseHTML() {
    const read = accepts => (element) => {
      const src = allowedEmbedSrc(element.getAttribute('src'));
      return !!src && accepts(src) && {
        src,
        title: oneLine(element.getAttribute('title')) || null,
        width: pixels(element, 'width'),
        height: pixels(element, 'height'),
        source: null,
      };
    };
    return [
      // Our own, on its way from one place to another.
      { tag: 'iframe[data-rn-embed]', getAttrs: read(() => true) },
      // From a page, where a frame of a site we do not know is mostly an ad.
      { tag: 'iframe[src]', getAttrs: read(isKnownSite) },
    ];
  },

  renderHTML: ({ HTMLAttributes }) => ['iframe', { ...HTMLAttributes, 'data-rn-embed': '' }],

  addNodeView: () => createEmbedView,
});
