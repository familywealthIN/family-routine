/**
 * Which iframes user-written markdown may embed. The list belongs to the
 * markdown editor, which draws them; every host on it must also be in the
 * CSP's `frame-src` (markdownEmbeds.test.js checks that).
 */
export {
  EMBED_HOSTS,
  allowedEmbedSrc,
  splitEmbeds,
  splitEmbeds as default,
} from '@routine-notes/markdown-editor/features/media/embeds';
