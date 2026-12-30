import { Node } from '@tiptap/core';
import { createNodeView } from './nodeView';

/**
 * Not Tiptap's own code block: its attributes, keys, typing rules and pasting
 * would all have to be replaced.
 */
export const CodeBlock = Node.create({
  name: 'codeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  addAttributes: () => ({
    /** The language as written, `js` say, or `''`. See `languages.js`. */
    language: {
      default: '',
      parseHTML: (element) => {
        const code = element.querySelector('code');
        const [, name] = /(?:^|\s)lang(?:uage)?-(\S+)/.exec((code || element).className) || [];
        return name || '';
      },
    },
    /** The rest of the line after the fence, with the space before it. */
    meta: {
      default: '',
      parseHTML: element => element.getAttribute('data-meta') || '',
    },
  }),

  parseHTML: () => [{ tag: 'pre', preserveWhitespace: 'full' }],

  // For the clipboard; on screen it is the node view.
  renderHTML: ({ node: { attrs } }) => [
    'pre',
    attrs.meta ? { 'data-meta': attrs.meta } : {},
    ['code', attrs.language ? { class: `language-${attrs.language}` } : {}, 0],
  ],

  addNodeView: () => createNodeView,
});
