/** What is on the clipboard as nodes of the editor. */
import { DOMParser, Fragment, Slice } from '@tiptap/pm/model';
import { linesIn } from './code';
import { cleanHtml } from './html';
import { looksLikeMarkdown } from './looksLikeMarkdown';
import { blocksOf, childrenOf } from './pieces';

const isBlank = node => node.type.name === 'paragraph'
  && childrenOf(node).every(child => child.type.name === 'hardBreak' || (child.isText && !child.text.trim()));

const withoutBlanks = content => Fragment.from(childrenOf(content).filter(node => !isBlank(node)));

/** Lines all indented by as much were cut out of something. */
function dedent(text) {
  const lines = text.split('\n');
  const indents = lines.filter(line => line.trim()).map(line => /^[ \t]*/.exec(line)[0]);
  const shared = indents.reduce((least, indent) => {
    let size = 0;
    while (size < least.length && least[size] === indent[size]) size += 1;
    return least.slice(0, size);
  }, indents[0] || '');
  return lines.map(line => (line.trim() ? line.slice(shared.length) : '')).join('\n');
}

/** A word copied with the space beside it, which parsers take off. */
function withEdges(schema, content, text) {
  if (content.childCount !== 1 || content.firstChild.type.name !== 'paragraph') return content;
  const spaces = [/^ +(?=\S)/, /\S( +)$/].map(edge => edge.test(text));
  const space = Fragment.from(schema.text(' '));
  const line = content.firstChild;
  let inline = line.content;
  if (spaces[0]) inline = space.append(inline);
  if (spaces[1]) inline = inline.append(space);
  return Fragment.from(line.copy(inline));
}

function readMarkdown(editor, text) {
  const content = withoutBlanks(editor.markdown.parseFragment(dedent(text)));
  return withEdges(editor.schema, content, text);
}

/** Text as it is: an empty line starts a paragraph, a new line breaks one. */
export function readLines({ schema }, text, marks = []) {
  const { hardBreak, paragraph } = schema.nodes;
  return Fragment.from(text.replace(/^\n+|\n+$/g, '').split(/\n(?:[ \t]*\n)+/).map(part => (
    paragraph.create(null, part.split('\n').reduce((nodes, line, index) => {
      if (index) nodes.push(hardBreak.create());
      if (line) nodes.push(schema.text(line, marks));
      return nodes;
    }, []))
  )));
}

/** Plain text without any HTML beside it. */
export function readText(editor, text, marks) {
  return looksLikeMarkdown(dedent(text)) ? readMarkdown(editor, text) : readLines(editor, text, marks);
}

const MONOSPACE = /font-family:[^;]*(mono|menlo|consolas|courier)/i;
const PROSE = 'code, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, a, img';

/**
 * The block that VS Code or a JetBrains editor put its coloured text in. The
 * colours say nothing, and the text beside them is what was written.
 */
function codeEditorBlock(dom) {
  const [block] = Array.from(dom.children).filter(each => !/^(META|STYLE|LINK|TITLE)$/.test(each.nodeName));
  if (!block || !/^(DIV|PRE)$/.test(block.nodeName) || block.querySelector(PROSE)) return null;
  const style = block.getAttribute('style') || '';
  const isCode = MONOSPACE.test(style)
    && (block.nodeName === 'PRE' || /white-space:\s*pre\b/i.test(style));
  return isCode ? block : null;
}

function readCodeEditor(editor, block, text) {
  if (looksLikeMarkdown(text, { inline: false })) return readMarkdown(editor, text);
  const { codeBlock } = editor.schema.nodes;
  // A `<pre>` says it is code. VS Code says which language it is in, for the
  // code feature; what comes through here is plain text.
  return block.nodeName === 'PRE' && codeBlock && /\n\s*\S/.test(text)
    ? Fragment.from(codeBlock.create(null, editor.schema.text(text.replace(/\n$/, ''))))
    : readLines(editor, text);
}

/** HTML that has nothing over its text: lines, and addresses made links. */
const isOnlyText = root => Array.from(root.querySelectorAll('*')).every(element => (
  /^(P|BR)$/.test(element.nodeName)
    || (element.nodeName === 'A' && element.textContent === element.getAttribute('href'))
));

/** Cells that go into the rows below a header are no header themselves. */
function isBelowHeader({ $from }) {
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.spec.tableRole === 'table') return $from.index(depth) > 0;
  }
  return false;
}

/** HTML from another app. `text` is the plain text it came with, if any. */
export function readHtml(editor, dom, text) {
  const { schema, markdown: { md } } = editor;
  const block = codeEditorBlock(dom);
  if (block) return readCodeEditor(editor, block, text || linesIn(block));
  const clean = cleanHtml(dom, { schema, md, hasHeader: !isBelowHeader(editor.state.selection) });
  if (text && isOnlyText(clean) && looksLikeMarkdown(text)) return readMarkdown(editor, text);
  const content = withoutBlanks(DOMParser.fromSchema(schema).parse(clean).content);
  return withEdges(schema, content, text.replace(/ /g, ' '));
}

/**
 * Links that are only their address, which markdown writes without brackets.
 * Nothing in HTML tells them from links somebody made.
 */
function withAutoLinks(fragment, md) {
  return Fragment.from(childrenOf(fragment).map((node) => {
    if (!node.isText) return node.childCount ? node.copy(withAutoLinks(node.content, md)) : node;
    const link = node.marks.find(mark => mark.type.name === 'link');
    if (!link || link.attrs.auto || link.attrs.title) return node;
    const [match] = md.linkify.match(node.text) || [];
    const isAddress = !!match && match.index === 0 && match.lastIndex === node.text.length
      && md.normalizeLink(match.url).replace(/\/$/, '') === link.attrs.href.replace(/\/$/, '');
    if (!isAddress) return node;
    const auto = link.type.create({ href: md.normalizeLink(match.url), auto: true });
    return node.mark(auto.addToSet(link.removeFromSet(node.marks)));
  }));
}

/**
 * One form for everything that is pasted, so that whoever handles it has few
 * cases: the content of one line, or blocks, open where text joins text.
 */
export function toSlice(editor, content) {
  if (!content.childCount) return Slice.empty;
  const linked = withAutoLinks(content, editor.markdown.md);
  const inline = childrenOf(linked).every(node => node.isInline);
  if (inline) return new Slice(linked, 0, 0);
  const blocks = blocksOf(editor.schema, { content: linked });
  const [first] = blocks;
  if (blocks.length === 1 && first.type.name === 'paragraph') return new Slice(first.content, 0, 0);
  const opens = node => (/^(paragraph|heading)$/.test(node.type.name) ? 1 : 0);
  return new Slice(Fragment.from(blocks), opens(first), opens(blocks[blocks.length - 1]));
}
