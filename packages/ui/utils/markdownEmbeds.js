/**
 * Which iframes user-written markdown may embed. The rules belong to the
 * markdown editor, which draws them; the CSP's `frame-src` has to let the same
 * pages load (markdownEmbeds.test.js checks that).
 */
export {
  allowedEmbedSrc,
  splitEmbeds,
  splitEmbeds as default,
} from '@routine-notes/markdown-editor/features/media/embeds';
