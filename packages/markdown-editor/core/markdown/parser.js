import { MarkdownParser } from 'prosemirror-markdown';
import { blankLinesAbove, emptyParagraphs } from './blankParagraphs';

/**
 * Splits markdown-it's flat token list into its top-level blocks. Tokens
 * without a source position (nothing in our dialect makes any at the top
 * level) join the block before them.
 */
function topLevelGroups(tokens) {
  const groups = [];
  let depth = 0;
  tokens.forEach((token) => {
    if (depth === 0 && token.nesting >= 0 && token.map) {
      groups.push({ tokens: [], start: token.map[0], end: token.map[1] });
    }
    if (groups.length) groups[groups.length - 1].tokens.push(token);
    depth += token.nesting;
  });
  return groups;
}

/**
 * prosemirror-markdown drops a node silently when its content does not fit the
 * schema. Losing someone's text is the one thing this editor must not do, so
 * make it an error; the caller keeps the block's source instead.
 */
function refuseSilentLoss(state) {
  if (state.rnGuarded) return;
  state.rnGuarded = true;
  const addNode = state.addNode.bind(state);
  state.addNode = (type, attrs, content) => {
    const node = addNode(type, attrs, content);
    if (!node) throw new Error(`Markdown does not fit the editor schema at ${type.name}`);
    return node;
  };
}

export function createParser({ schema, md, features }) {
  const parser = new MarkdownParser(schema, { parse: tokens => tokens }, features.tokens);
  const handlers = { ...parser.tokenHandlers, ...features.handlers };
  Object.keys(handlers).forEach((type) => {
    const handler = handlers[type];
    parser.tokenHandlers[type] = (state, ...rest) => {
      refuseSilentLoss(state);
      handler(state, ...rest);
    };
  });

  // `[label]: url` definitions of the document last parsed: with one in play,
  // a typed `[label]` is a link and has to be escaped to stay text.
  let references = {};

  /** Tokens to nodes. Throws when a token or its content has no place. */
  function toNodes(tokens) {
    const doc = parser.parse(tokens);
    const nodes = [];
    doc.forEach(node => nodes.push(node));
    return nodes;
  }

  function rawBlock(source) {
    return schema.nodes.rawBlock.create(null, source ? schema.text(source) : null);
  }

  /**
   * Parses a whole document. `onBlock` receives, for each block of source, the
   * nodes it became and everything needed to write it back untouched. Without
   * it, `markdown` is only a fragment and nothing about it is remembered.
   */
  function parse(markdown, onBlock) {
    const source = String(markdown || '').replace(/\r\n?/g, '\n');
    const lines = source.split('\n');
    const nodes = [];
    let cursor = 0;
    let previous = null;

    const add = (start, end, build) => {
      const above = blankLinesAbove(lines, start, cursor);
      const empties = emptyParagraphs(above, !previous);
      for (let i = 0; i < empties; i += 1) nodes.push(schema.nodes.paragraph.create());

      const text = lines.slice(start, end).join('\n');
      let built;
      try {
        built = build(text);
      } catch (error) {
        built = [rawBlock(text)];
      }
      if (!built.length) built = [rawBlock(text)];
      nodes.push(...built);
      if (onBlock) {
        onBlock({
          nodes: built,
          source: text,
          gap: lines.slice(start - above, start).map(line => `${line}\n`).join(''),
          empties,
          previous,
        });
      }
      previous = built[built.length - 1];
      cursor = end;
    };

    /** Source no token covers, such as a link reference definition. */
    const addUncovered = (until) => {
      let line = cursor;
      while (line < until) {
        if (lines[line].trim()) {
          let end = line;
          while (end < until && lines[end].trim()) end += 1;
          add(line, end, text => [rawBlock(text)]);
          line = end;
        } else {
          line += 1;
        }
      }
    };

    const env = {};
    const groups = topLevelGroups(md.parse(source, env));
    if (onBlock) references = env.references || {};
    groups.forEach((group) => {
      // A list's range runs over the blank lines after it.
      let end = Math.min(group.end, lines.length);
      while (end > group.start + 1 && !lines[end - 1].trim()) end -= 1;
      addUncovered(group.start);
      add(group.start, end, () => toNodes(group.tokens));
    });
    addUncovered(lines.length);

    const tail = previous ? lines.slice(cursor).map(line => `\n${line}`).join('') : '';
    if (!nodes.length) nodes.push(schema.nodes.paragraph.create());
    return { doc: schema.topNodeType.create(null, nodes), tail, last: previous };
  }

  /**
   * How `text` reads as the content of one textblock, or null when it would
   * not be that at all. `after` is the marker in front of it; `cell` puts it
   * in a table cell.
   */
  function parseInline(text, { after = '', cell = false } = {}) {
    // Every line goes where it will be written: `===` below a line of text is
    // more text outside its list or quote, and makes a heading in there.
    const indent = /^(?:\s*(?:>|[-*+]|\d+[.)])\s)*/.exec(after)[0].replace(/[^>\s]/g, ' ');
    const inTemplate = content => md.parse(
      cell ? `|x|\n|-|\n|${content}|` : after + content.replace(/\n/g, `\n${indent}`),
      { references: { ...references } },
    );
    try {
      const tokens = inTemplate(text);
      const shape = list => list.map(token => token.type).join();
      if (shape(tokens) !== shape(inTemplate('x'))) return null;
      const inline = tokens.filter(token => token.type === 'inline').pop();
      return toNodes([
        { type: 'paragraph_open', nesting: 1 },
        inline,
        { type: 'paragraph_close', nesting: -1 },
      ])[0].content;
    } catch (error) {
      return null;
    }
  }

  return { parse, parseInline };
}
