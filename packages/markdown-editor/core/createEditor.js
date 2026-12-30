import { Editor } from '@tiptap/vue-2';
import coreSyntax from './markdown/coreSyntax';
import { createCodec } from './markdown';
import { coreExtensions } from './extensions';
import { composeFeatures } from './registry';

const normalise = markdown => String(markdown || '').replace(/\r\n?/g, '\n');

/**
 * A Tiptap editor whose document is markdown.
 *
 * `editor.markdown` is the codec plus:
 *   get()        the document as markdown;
 *   set(value)   replaces the document. A value equal to the current one is
 *                ignored, so a host may echo every change straight back.
 *
 * `onChange(markdown)` runs when an edit changes the markdown: never on open,
 * and never for `set`.
 */
export function createEditor({
  value = '',
  features = [],
  placeholder = '',
  variant = 'default',
  context = {},
  attributes = {},
  onChange = () => {},
  ...options
}) {
  const composed = composeFeatures([coreSyntax, ...features]);
  const shared = Object.assign(context, { variant, placeholder, blocks: composed.blocks });
  let current = normalise(value);

  const editor = new Editor({
    // The caller sets `contentComponent` and then mounts, so Vue node views
    // have a parent from their first render.
    element: null,
    injectCSS: false,
    extensions: [
      ...coreExtensions({ features: composed, context: shared }),
      ...composed.extensions.reduce((all, build) => all.concat(build(shared)), []),
    ],
    editorProps: {
      attributes: {
        class: `rn-markdown rn-markdown--editable rn-markdown--${variant}`,
        'aria-multiline': 'true',
        ...attributes,
      },
    },
    ...options,
    onBeforeCreate: ({ editor: created }) => {
      created.markdown = createCodec({ schema: created.schema, features: composed });
      // Hand over the document itself: the codec recognises its nodes later.
      created.options.content = created.markdown.parse(current);
    },
    onUpdate: ({ transaction }) => {
      if (transaction.getMeta('rnSetValue')) return;
      const next = editor.markdown.get();
      if (next === current) return;
      current = next;
      onChange(next);
    },
  });

  editor.features = composed;
  editor.markdown.get = () => editor.markdown.serialize(editor.state.doc);
  editor.markdown.set = (next) => {
    const markdown = normalise(next);
    if (markdown === current) return;
    current = markdown;
    const { state, view } = editor;
    const doc = editor.markdown.parse(markdown);
    view.dispatch(state.tr
      .replaceWith(0, state.doc.content.size, doc.content)
      .setMeta('rnSetValue', true)
      .setMeta('addToHistory', false));
  };
  return editor;
}
