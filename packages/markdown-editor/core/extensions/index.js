import { InputRule, Mark, Node } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { Highlight } from '@tiptap/extension-highlight';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { Code } from '@tiptap/extension-code';
import { HardBreak } from '@tiptap/extension-hard-break';
import { HorizontalRule } from '@tiptap/extension-horizontal-rule';
import { Paragraph } from '@tiptap/extension-paragraph';
import { blockShortcuts } from '../blocks';
import { CoreCommands } from '../commands';
import { AutoLinks } from './autoLinks';
import { Placeholder } from './placeholder';

/**
 * Markdown nothing else can represent, shown and kept as its source. Losing
 * text to an unsupported construct is never an option.
 */
const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseHTML: () => [{ tag: 'pre[data-raw-markdown]', preserveWhitespace: 'full', priority: 60 }],
  renderHTML: () => ['pre', { 'data-raw-markdown': '', class: 'rn-md-raw' }, 0],
});

/**
 * Not in the `inline` group, so a heading or a table cell, which markdown
 * keeps on one line, does not accept it.
 */
const LineBreak = HardBreak.extend({
  group: '',
  addKeyboardShortcuts() {
    return {
      'Shift-Enter': () => (
        this.editor.state.selection.$from.parent.type.contentMatch.matchType(this.type)
          ? this.editor.commands.setHardBreak()
          : this.editor.commands.splitBlock()
      ),
    };
  },
});

/** `---` stays text where no divider fits, as in a table cell. Tiptap deletes it. */
const Divider = HorizontalRule.extend({
  addInputRules() {
    return this.parent().map(({ find, handler }) => new InputRule({
      find,
      handler: (props) => {
        const $from = props.state.doc.resolve(props.range.from);
        const index = $from.index(-1);
        return $from.node(-1).canReplaceWith(index, index, this.type) ? handler(props) : null;
      },
    }));
  },
});

const ParagraphWithBreaks = Paragraph.extend({ content: '(inline | hardBreak)*' });

/**
 * Code may be bold, struck or linked, as markdown allows. It ranks last
 * (`priority`) because the serializer writes it innermost.
 */
const InlineCode = Code.extend({ priority: 40, excludes: 'code subscript superscript' });

/** Markdown reads no formatting inside these, so they rank just before code. */
const tight = extension => extension.extend({
  priority: 45,
  excludes: 'code subscript superscript',
});

/**
 * Not Tiptap's own link: that one links as you type by rules of its own, and
 * the read-only view would disagree about what is a link.
 */
const Link = Mark.create({
  name: 'link',
  // Outermost, so a link stays whole when part of its text is bold.
  priority: 1000,
  inclusive: false,
  keepOnSplit: false,
  addAttributes: () => ({
    href: { default: null },
    title: { default: null },
    /** A bare URL: written without brackets, and kept in step by AutoLinks. */
    auto: { default: false, rendered: false },
  }),
  parseHTML: () => [{ tag: 'a[href]:not([href *= "javascript:" i])' }],
  renderHTML: ({ HTMLAttributes }) => [
    'a',
    { ...HTMLAttributes, target: '_blank', rel: 'noopener noreferrer nofollow' },
    0,
  ],
});

export function coreExtensions({ features, context }) {
  return [
    StarterKit.configure({
      bulletList: false,
      code: false,
      codeBlock: false,
      hardBreak: false,
      horizontalRule: false,
      link: false,
      listItem: false,
      listKeymap: false,
      orderedList: false,
      paragraph: false,
      dropcursor: { color: false, width: false, class: 'rn-md-dropcursor' },
    }),
    ParagraphWithBreaks,
    LineBreak,
    Divider,
    RawBlock,
    Highlight,
    tight(Subscript),
    tight(Superscript),
    InlineCode,
    Link,
    AutoLinks,
    CoreCommands,
    blockShortcuts(features.blocks),
    Placeholder({ features, context }),
  ];
}
