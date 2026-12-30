import { createEditorDialect } from './dialect';
import { createParser } from './parser';
import { createSerializer } from './serializer';

/**
 * Markdown in, ProseMirror document out, and back. One codec belongs to one
 * editor: it remembers the source of the document it last parsed.
 */
export function createCodec({ schema, features }) {
  const md = createEditorDialect(features.dialect);
  const parser = createParser({ schema, md, features });
  const serializer = createSerializer({ schema, md, features, parser });
  return {
    md,
    parse: serializer.parse,
    serialize: serializer.serialize,
    /** One top-level node as markdown. */
    serializeBlock: node => serializer.renderBlock(node, false),
    /** `markdown` as nodes, without touching what `parse` remembered. */
    parseFragment(markdown) {
      return parser.parse(markdown).doc.content;
    },
  };
}
