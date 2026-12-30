/**
 * Code blocks: ```` ``` ```` with a language, coloured by highlight.js, which
 * loads by itself the first time a page needs it.
 *
 * Indented code reads as code too, and is written with fences once edited.
 */
import { toCode } from './commands';
import { CodeHighlighting } from './highlighting';
import { joinInfo, splitInfo } from './languages';
import LanguageMenu from './LanguageMenu.vue';
import { CodeBlock } from './node';
import { CodeTyping } from './typing';
import view from './view';

/** A fence that nothing in the code or on its own line can be taken for. */
function fenceFor(text, info) {
  // Markdown allows no backtick on the line of a backtick fence.
  const mark = info.includes('`') ? '~' : '`';
  const runs = text.match(new RegExp(`${mark}+`, 'g')) || [];
  return mark.repeat(Math.max(3, ...runs.map(run => run.length + 1)));
}

/** A line of code, behind the `> ` or the indent of what the block is in. */
function writeLine(state, line) {
  const { delim } = state;
  // An empty line needs no more of it than it takes to stay in there.
  if (!line) state.delim = delim.replace(/\s+$/, '');
  state.write(`${line}\n`);
  state.delim = delim;
}

const getAttrs = token => splitInfo(token.info);

/** What else can be in a line of text, a picture say, as its markdown. */
const markdownOf = editor => node => editor.markdown
  .serializeBlock(editor.schema.nodes.paragraph.create(null, node));

export default {
  ...view,

  tokens: {
    fence: { block: 'codeBlock', getAttrs },
    code_block: { block: 'codeBlock', getAttrs },
  },

  nodes: {
    codeBlock(state, node) {
      const info = joinInfo(node.attrs);
      const fence = fenceFor(node.textContent, info);
      state.write(`${fence}${info}\n`);
      if (node.childCount) node.textContent.split('\n').forEach(line => writeLine(state, line));
      state.write(fence);
      state.closeBlock(node);
    },
  },

  extensions: () => [CodeBlock, CodeHighlighting, CodeTyping],

  ui: [LanguageMenu],

  blocks: [
    {
      id: 'code',
      title: 'Code',
      hint: 'Code with its colours',
      icon: 'code',
      keywords: ['codeblock', 'snippet', 'pre', 'monospace', 'programming'],
      markdown: '```',
      shortcut: 'Mod-Alt-8',
      group: 'Advanced',
      order: 70,
      turnInto: true,
      matches: node => node.type.name === 'codeBlock',
      command: (chain, editor) => chain.command(toCode(markdownOf(editor))),
    },
  ],
};
