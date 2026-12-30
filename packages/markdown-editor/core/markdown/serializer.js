import { MarkdownSerializerState } from 'prosemirror-markdown';
import { gapFor } from './blankParagraphs';
import { escapeMarkdown } from './escape';

/**
 * How hard a textblock's text is worked over before it is written. Each block
 * uses the first level that reads back as what is on screen.
 */
const PLAIN = 'plain';
const ESCAPED = 'escaped';
const ENCODED = 'encoded';

const isBlank = node => node.type.name === 'paragraph' && node.childCount === 0;
const listMarker = text => (/^\s*(?:([-*+])|\d+([.)]))/.exec(text) || []).slice(1).join('');
const isAutoLink = mark => mark.type.name === 'link' && mark.attrs.auto;

/**
 * Inline content as a comparable string. Ignores what markdown cannot hold:
 * marks on spaces, and spaces at the edge of a line.
 */
function inlineSignature(content) {
  const runs = [];
  content.forEach((node) => {
    const marks = node.marks
      .filter(mark => !isAutoLink(mark))
      .map(mark => `${mark.type.name}${JSON.stringify(mark.attrs)}`)
      .sort()
      .join();
    if (node.isText) {
      Array.from(node.text).forEach((char) => {
        runs.push(/\s/.test(char) ? [char, ''] : [char, marks]);
      });
    } else if (node.type.name === 'hardBreak') {
      runs.push(['\n', '']);
    } else {
      runs.push([`\u0000${node.type.name}${JSON.stringify(node.attrs)}`, marks]);
    }
  });
  let line = [];
  const lines = [line];
  runs.forEach((run) => {
    if (run[0] === '\n') {
      line = [];
      lines.push(line);
    } else {
      line.push(run);
    }
  });
  const isSpace = run => /^\s$/.test(run[0]);
  lines.forEach((each) => {
    while (each.length && isSpace(each[0])) each.shift();
    while (each.length && isSpace(each[each.length - 1])) each.pop();
  });
  while (lines.length > 1 && !lines[lines.length - 1].length) lines.pop();
  return JSON.stringify(lines);
}

/**
 * `text` as it goes in a table row: on one line, and with a backslash before
 * each `|`, which would start the next cell. One that has a backslash already
 * needs no other, except in code, where the first one is part of the text:
 * that is what `twice` is for.
 */
function toCell(text, twice = false) {
  return text
    // A backslash alone on a line is how an empty line is written.
    .replace(/^\\\n/gm, '\n')
    .replace(/\n/g, '<br>')
    .replace(/(\\*)\|/g, (pipe, slashes) => (
      slashes.length % 2 && !twice ? pipe : `${slashes}\\|`
    ));
}

/** prosemirror-markdown's state, with our spacing and escaping rules. */
class WriterState extends MarkdownSerializerState {
  constructor(writer, { level = null, alternate = false } = {}) {
    super(writer.nodes, writer.marks, { hardBreakNodeName: 'hardBreak', tightLists: true });
    this.writer = writer;
    /** Set while one textblock is being tried at an escaping level. */
    this.level = level;
    /**
     * True when the block being written follows another of its kind and must
     * look different or markdown would join the two: a list writer switches
     * from `-` to `*`, or from `1.` to `1)`.
     */
    this.alternate = alternate;
  }

  text(text, escape = true) {
    const inline = this.inlineContext;
    if (!inline || !escape || this.level === PLAIN) {
      super.text(text, false);
      return;
    }
    inline.text += escapeMarkdown(text, {
      lineStart: !inline.text || inline.text[inline.text.length - 1] === '\n',
      linkify: this.writer.linkify,
    });
  }

  /** Writes `parent`'s blocks, keeping empty paragraphs between them. */
  renderContent(parent) {
    const outer = this.alternate;
    let previous = null;
    let empties = 0;
    let alternate = false;
    parent.forEach((node, offset, index) => {
      if (isBlank(node) && parent.childCount > 1) {
        empties += 1;
        return;
      }
      if (previous) {
        alternate = this.writer.repeats(previous, node) && !alternate;
        this.flushClose(this.writer.gap(previous, node, empties, parent).length);
      }
      this.alternate = alternate;
      this.render(node, parent, index);
      previous = node;
      empties = 0;
    });
    this.alternate = outer;
  }

  renderInline(parent, fromBlockStart = true) {
    if (this.level) super.renderInline(parent, fromBlockStart);
    else this.renderText(parent, { after: fromBlockStart ? '' : '# ' });
  }

  /**
   * Writes a textblock's content. `after` is the marker the text will sit
   * behind (`'# '`, `'- '`, `'> '`), which decides what needs escaping: a
   * leading `[ ]` is plain text in a paragraph and a checkbox in a list item.
   * `cell` is for a table cell, which holds inline text only.
   */
  renderText(node, { after = '', cell = false } = {}) {
    const text = this.writer.inline(node, after, cell);
    if (text) super.text(text, false);
  }
}

export function createSerializer({ schema, md, features, parser }) {
  const kept = new WeakMap();
  const rendered = new WeakMap();
  const inlineCache = new WeakMap();
  let tail = { after: null, text: '' };

  const writer = {
    nodes: features.nodes,
    marks: features.marks,
    linkify: md.linkify,

    /** Two of these in a row need different markers to stay two. */
    repeats(previous, node) {
      return previous.type === node.type && features.alternating.includes(node.type.name);
    },

    /** The newlines between two sibling blocks. */
    gap(previous, node, empties, parent) {
      if (!empties) {
        for (let i = 0; i < features.gaps.length; i += 1) {
          const lines = features.gaps[i](previous, node, parent);
          if (lines) return '\n'.repeat(lines);
        }
      }
      return gapFor(empties, false);
    },

    inline(node, after, cell) {
      if (!node.childCount) return '';
      const key = cell ? 'cell' : after;
      let cached = inlineCache.get(node);
      if (!cached) {
        cached = {};
        inlineCache.set(node, cached);
      }
      if (cached[key] === undefined) cached[key] = writer.chooseInline(node, after, cell);
      return cached[key];
    },

    chooseInline(node, after, cell) {
      const wanted = inlineSignature(node.content);
      const write = (level) => {
        const state = new WriterState(writer, { level });
        state.renderInline(node);
        // Markdown drops these spaces, or takes four of them for code.
        return state.out.replace(/^[ \t]+/gm, '').replace(/\s+$/, '');
      };
      const readsBack = (text) => {
        const read = parser.parseInline(text, { after, cell });
        return !!read && inlineSignature(read) === wanted;
      };
      const levels = [PLAIN, ESCAPED, ENCODED].map(write);
      const texts = cell
        ? [...levels.map(text => toCell(text)), ...levels.map(text => toCell(text, true))]
        : levels;
      return texts.find(readsBack) || texts[1];
    },
  };

  function renderBlock(node, alternate) {
    let cached = rendered.get(node);
    if (!cached) {
      cached = {};
      rendered.set(node, cached);
    }
    if (cached[alternate] === undefined) {
      const state = new WriterState(writer, { alternate });
      state.render(node, schema.topNodeType.create(null, node), 0);
      cached[alternate] = state.out.replace(/\n+$/, '');
    }
    return cached[alternate];
  }

  /** The source of the block starting at `index`, if all of it is unchanged. */
  function keptBlock(doc, index) {
    const block = kept.get(doc.child(index));
    const whole = !!block && block.nodes.every((node, i) => doc.maybeChild(index + i) === node);
    return whole ? block : null;
  }

  /**
   * True when `block`, the last of its note, would take in what has been added
   * below it: a code fence nobody closed runs on to the end.
   */
  function runsOn(block) {
    if (block.runsOn === undefined) {
      const { lastChild } = parser.parse(`${block.source}\n\nx`).doc;
      block.runsOn = lastChild.type.name !== 'paragraph' || lastChild.textContent !== 'x';
    }
    return block.runsOn;
  }

  /** Whether anything but empty paragraphs comes after `index`. */
  function isFollowed(doc, index) {
    for (let i = index + 1; i < doc.childCount; i += 1) {
      if (!isBlank(doc.child(i))) return true;
    }
    return false;
  }

  /**
   * Writes the document. A block nobody touched is still the very node the
   * parser made, and is written back exactly as it was found: opening a note
   * and fixing one word changes one line, whatever style the rest is in.
   */
  function serialize(doc) {
    let out = '';
    let previous = null;
    let previousText = '';
    let empties = 0;
    let index = 0;

    while (index < doc.childCount) {
      const node = doc.child(index);
      if (isBlank(node)) {
        empties += 1;
        index += 1;
      } else {
        let block = keptBlock(doc, index);
        // Leading spaces mean something else once the block above changes.
        if (block && block.previous !== previous && /^\s/.test(block.source)) block = null;
        const last = block && block.nodes[block.nodes.length - 1];
        if (last && last === tail.after && isFollowed(doc, index + block.nodes.length - 1)
          && runsOn(block)) block = null;
        let text = block ? block.source : renderBlock(node, false);
        if (previous && writer.repeats(previous, node)
          && listMarker(text) === listMarker(previousText)) {
          block = null;
          text = renderBlock(node, false);
          if (listMarker(text) === listMarker(previousText)) text = renderBlock(node, true);
        }

        if (block && block.previous === previous && block.empties === empties) {
          out += (previous ? '\n' : '') + block.gap;
        } else {
          out += previous ? writer.gap(previous, node, empties, doc) : gapFor(empties, true);
        }

        out += text;
        previousText = text;
        index += block ? block.nodes.length : 1;
        previous = doc.child(index - 1);
        empties = 0;
      }
    }

    return previous && previous === tail.after ? out + tail.text : out;
  }

  /** Parses `markdown`, remembering its source for `serialize`. */
  function parse(markdown) {
    const result = parser.parse(markdown, block => kept.set(block.nodes[0], block));
    tail = { after: result.last, text: result.tail };
    return result.doc;
  }

  return { parse, serialize, renderBlock };
}
