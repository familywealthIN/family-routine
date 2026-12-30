/**
 * HTML from anywhere, written again with only what the editor has: headings,
 * formatting, links, lists, to-dos, quotes, callouts, toggles, code, tables,
 * rules and pictures. Whatever else there is loses its look and keeps its
 * text. A feature that is off has no node in the schema, and what it would
 * have shown becomes lines of text.
 *
 * The result goes through ProseMirror's own parser, see paste.js.
 */
import { marksOf, styleOf, TAG_OF } from './styles';
import { cellsOf, isLayout } from './tables';
import { codeOf } from './code';

const SKIP = /^(SCRIPT|STYLE|HEAD|TITLE|META|LINK|BASE|NOSCRIPT|TEMPLATE|BUTTON|SELECT|OPTION|TEXTAREA|SVG|OBJECT|EMBED|CANVAS|AUDIO|VIDEO|MAP|RP|RT|#COMMENT)$/;
const BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|NAV|ASIDE|FIGURE|FIGCAPTION|ADDRESS|CENTER|FIELDSET|LEGEND|FORM|DL|DT|DD|H[1-6]|CAPTION|DETAILS|SUMMARY|HGROUP|TR|TBODY|THEAD|TFOOT|UL|OL|LI|BLOCKQUOTE)$/;
const BOX = /^\s*(?:\[([ xX])\]|([☐☑☒✓✔]))\s*/;

const nameOf = node => node.nodeName.toUpperCase();
const childrenOf = node => Array.from(node.childNodes);
const classOf = element => element.getAttribute('class') || '';
const isListElement = node => !!node && /^[UO]L$/.test(node.nodeName);
const isBreak = node => !!node && node.nodeName === 'BR';
const isBlankText = node => node.nodeType === 3 && !node.nodeValue.trim();

function isHidden(element, style) {
  return element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true'
    || style.display === 'none' || style['mso-hide'] === 'all'
    // The last is the name of the language above code in our own view.
    || /(^|\s)(sr-only|visually-hidden|rn-code__bar)(\s|$)/.test(classOf(element));
}

/** A to-do of our read-only view. Browsers leave out its box when they copy. */
const isViewTodo = item => /(^|\s)rn-md-todo(\s|$)/.test(classOf(item));

function isStruck(item) {
  const line = item.querySelector('p');
  return !!line && !!marksOf(line, styleOf(line), {}).strike;
}

/** A callout's kind for the emoji other apps start one with. */
function kindOfEmoji(text) {
  if (/^\s*💡/.test(text)) return 'tip';
  if (/^\s*(⚠|🚧)/.test(text)) return 'warning';
  if (/^\s*(🚨|🛑|⛔|🔥|❌)/.test(text)) return 'caution';
  if (/^\s*(❗|‼|📣)/.test(text)) return 'important';
  return /^\s*(ℹ|📌|📝|🗒|ℹ️)/.test(text) ? 'note' : '';
}

/** The kind of callout `element` is, or ''. */
function calloutKind(element) {
  const [, github] = /markdown-alert-(\w+)/.exec(classOf(element)) || [];
  if (github) return github;
  if (element.hasAttribute('data-callout')) return element.getAttribute('data-callout') || 'note';
  return nameOf(element) === 'ASIDE' ? kindOfEmoji(element.textContent) : '';
}

/**
 * The state that goes down from an element to what is in it:
 *
 * - `marks` and `href`: the formatting and the link of the text;
 * - `keepLines`: whether new lines in the source are lines on the screen;
 * - `look`: the mark that text here has only because of where it is. Headings
 *   are bold, and what is done has a line through it.
 */
class Cleaner {
  constructor(source, { schema, md, hasHeader = true }) {
    this.nodes = schema.nodes;
    this.md = md;
    /** Whether the first row of a table is its header, as in markdown. */
    this.hasHeader = hasHeader;
    this.document = source.ownerDocument;
    this.root = this.create('div');
    /** Where blocks go, and the line that text goes to, if one is open. */
    this.box = this.root;
    this.line = null;
    this.lineTag = 'p';
    /** Set inside a line that cannot end, like a cell: what stands for it. */
    this.separator = null;
    this.separate = false;
    this.visitAll(source, { marks: {}, href: null, keepLines: false });
    this.endLine();
  }

  create(tag, attributes = {}) {
    const element = this.document.createElement(tag);
    Object.keys(attributes).forEach(name => element.setAttribute(name, attributes[name]));
    return element;
  }

  // Lines

  endLine() {
    const { line } = this;
    if (!line) return;
    if (this.separator !== null) {
      this.separate = !!line.textContent.trim() || !!line.querySelector('img');
      return;
    }
    while (line.lastChild && (isBreak(line.lastChild) || isBlankText(line.lastChild))) {
      line.lastChild.remove();
    }
    if (!line.firstChild) line.remove();
    this.line = null;
  }

  add(node) {
    if (!this.line) {
      this.line = this.create(this.lineTag);
      this.box.appendChild(this.line);
    }
    if (this.separate) {
      this.separate = false;
      this.line.appendChild(this.separator === ' '
        ? this.document.createTextNode(' ') : this.create('br'));
    }
    this.line.appendChild(node);
  }

  addText(value, state) {
    const text = value.replace(/ /g, ' ').replace(/[​﻿]/g, '');
    if (state.keepLines && /\n/.test(text)) {
      text.split(/\r?\n/).forEach((line, index) => {
        if (index) this.lineBreak();
        if (line) this.addText(line, state);
      });
      return;
    }
    if (!text.trim() && (!this.line || isBreak(this.line.lastChild) || this.separate)) return;
    if (text) this.addInline(this.document.createTextNode(text), state);
  }

  /** Puts `node` in the open line, in its marks and its link. */
  addInline(node, { marks, href, look }) {
    let wrapped = Object.keys(TAG_OF)
      .filter(mark => marks[mark] && mark !== look && !(mark === 'underline' && href))
      .reduce((inside, mark) => {
        const outside = this.create(TAG_OF[mark]);
        outside.appendChild(inside);
        return outside;
      }, node);
    if (href) {
      const link = this.create('a', { href });
      link.appendChild(wrapped);
      wrapped = link;
    }
    this.add(wrapped);
  }

  lineBreak() {
    if (!this.line) return;
    if (this.separator !== null) {
      this.endLine();
    } else if (isBreak(this.line.lastChild)) {
      // Two in a row are how a mail ends its paragraphs.
      this.endLine();
    } else {
      this.line.appendChild(this.create('br'));
    }
  }

  // Blocks

  /** Runs `visit` with `changes` made to this, and undoes them. */
  during(changes, visit) {
    const before = {};
    Object.keys(changes).forEach((name) => { before[name] = this[name]; });
    Object.assign(this, changes);
    visit();
    this.endLine();
    Object.assign(this, before);
  }

  /** A block holding other blocks. Nothing is left of an empty one. */
  within(element, visit) {
    this.endLine();
    this.box.appendChild(element);
    this.during({ box: element, lineTag: 'p' }, visit);
    if (!element.firstChild) element.remove();
  }

  /** One line of text, whatever blocks there are in it. */
  lineOf(element, separator, visit) {
    this.during({ line: element, separator, separate: false }, visit);
    this.separate = false;
    return element;
  }

  heading(element, level, state) {
    this.endLine();
    const heading = this.create(this.nodes.heading ? `h${level}` : 'p');
    this.during({ lineTag: heading.nodeName.toLowerCase() }, () => {
      this.lineOf(heading, ' ', () => this.visitAll(element, { ...state, look: 'bold' }));
    });
    if (heading.textContent.trim() || heading.querySelector('img')) this.box.appendChild(heading);
  }

  code(element, state) {
    const { text, language } = codeOf(element);
    if (!text.trim()) return;
    if (!this.nodes.codeBlock || this.separator !== null) {
      this.endLine();
      this.addText(text, { ...state, keepLines: true });
      this.endLine();
      return;
    }
    this.endLine();
    const code = this.create('code', language ? { class: `language-${language}` } : {});
    code.textContent = text;
    this.box.appendChild(this.create('pre')).appendChild(code);
  }

  table(table, state) {
    this.endLine();
    if (this.separator !== null || isLayout(table)) {
      this.visitAll(table, state);
      this.endLine();
      return;
    }
    if (table.caption) this.visit(table.caption, state);
    const rows = cellsOf(table).map((cells, index) => cells.map(({ source, align }) => {
      const cell = this.create(index ? 'td' : 'th', align ? { align } : {});
      if (!source) return cell;
      const plain = index || !this.hasHeader ? state : { ...state, look: 'bold' };
      this.lineOf(cell, this.nodes.table ? 'br' : ' ', () => this.visitAll(source, plain));
      return cell;
    }));
    if (this.nodes.table) {
      const body = this.create('tbody');
      rows.forEach(cells => body.appendChild(this.create('tr')).append(...cells));
      this.box.appendChild(this.create('table')).appendChild(body);
      return;
    }
    rows.forEach((cells) => {
      const line = this.create('p');
      cells.forEach((cell, index) => {
        if (index) line.appendChild(this.document.createTextNode(' | '));
        line.append(...childrenOf(cell));
      });
      if (line.textContent.trim()) this.box.appendChild(line);
    });
  }

  // Lists

  /** The list of this kind at the end of `box`, or a new one. */
  listIn(box, kind, start) {
    const last = box.lastElementChild;
    if (isListElement(last) && last.getAttribute('data-kind') === kind) return last;
    const list = this.create(kind === 'ol' ? 'ol' : 'ul', { 'data-kind': kind });
    if (kind === 'todo') list.setAttribute('data-type', 'taskList');
    if (kind === 'ol' && start > 1) list.setAttribute('start', start);
    return box.appendChild(list);
  }

  /**
   * An item of a list, `level` deep. Most apps nest their lists; Word writes
   * them flat and says how deep each line is.
   */
  item(state, {
    level = 1, ordered = false, start = 1, checked = null,
  }, visit) {
    this.endLine();
    let { box } = this;
    for (let i = 1; i < level && isListElement(box.lastElementChild); i += 1) {
      box = box.lastElementChild.lastElementChild;
    }
    const item = this.create('li');
    this.during({ box: item, lineTag: 'p' }, visit);

    const inner = childrenOf(item);
    if (checked === null && inner.length && inner.every(isListElement)) {
      // Only there to hold the next level.
      const above = isListElement(box.lastElementChild) && box.lastElementChild.lastElementChild;
      (above || box).append(...inner);
      return;
    }
    let done = checked;
    if (this.nodes.taskItem && done === null) done = this.takeBox(item);
    if (!inner.length && done === null) return;
    const first = item.firstChild;
    if (first && /^H\d$/.test(first.nodeName)) {
      const line = this.create('p');
      line.append(...childrenOf(first));
      first.replaceWith(line);
    }
    const kind = ordered ? 'ol' : 'ul';
    if (done !== null) {
      item.setAttribute('data-type', 'taskItem');
      item.setAttribute('data-checked', String(done));
      if (!item.firstChild || item.firstChild.nodeName !== 'P') item.prepend(this.create('p'));
    }
    this.listIn(box, done === null ? kind : 'todo', start).appendChild(item);
  }

  /** Whether the item starts with a box written as text, which is removed. */
  takeBox(item) {
    let text = item.firstChild;
    while (text && text.nodeType === 1 && !isListElement(text)) text = text.firstChild;
    const [found, mark, sign] = (text && text.nodeType === 3 && BOX.exec(text.nodeValue)) || [];
    if (!found) return null;
    text.nodeValue = text.nodeValue.slice(found.length);
    return mark ? mark !== ' ' : sign !== '☐';
  }

  /** The state of the to-do `item` is, or null when it is no to-do. */
  checkedOf(item) {
    if (!this.nodes.taskItem) return null;
    if (item.hasAttribute('data-checked')) return item.getAttribute('data-checked') === 'true';
    if (item.hasAttribute('aria-checked')) return item.getAttribute('aria-checked') === 'true';
    const box = Array.from(item.querySelectorAll('input[type="checkbox"], [role="checkbox"]'))
      .find(element => element.closest('li') === item);
    if (!box) return isViewTodo(item) ? isStruck(item) : null;
    return box.hasAttribute('checked') || box.getAttribute('aria-checked') === 'true';
  }

  /** Word on the web and Slack put every level beside the one above it. */
  levelOf(item, list) {
    if (list.parentNode.closest && list.parentNode.closest('li, ul, ol')) return 1;
    return Number(item.getAttribute('data-aria-level'))
      || Number(list.getAttribute('data-indent')) + 1;
  }

  listItem(item, state) {
    if (!this.nodes.listItem || this.separator !== null) {
      this.block(item, state);
      return;
    }
    const list = item.parentNode;
    const checked = this.checkedOf(item);
    // Google Docs strikes through what is done, and so do we.
    const done = checked && (item.getAttribute('role') === 'checkbox' || isViewTodo(item));
    this.item(state, {
      level: this.levelOf(item, list),
      ordered: nameOf(list) === 'OL',
      start: Number(list.getAttribute('start')) || 1,
      checked,
    }, () => this.visitAll(item, done ? { ...state, look: 'strike' } : state));
  }

  list(element, state) {
    this.endLine();
    childrenOf(element).forEach((child) => {
      // Google Docs puts the next level beside its item, not in it.
      const last = isListElement(child) && this.nodes.listItem && this.box.lastElementChild;
      if (isListElement(last) && last.lastElementChild) {
        this.during({ box: last.lastElementChild, line: null }, () => this.list(child, state));
      } else {
        this.visit(child, state);
      }
    });
    this.endLine();
  }

  /** A paragraph Word calls an item of a list. */
  wordItem(element, level, state) {
    const marker = Array.from(element.querySelectorAll('[style]'))
      .find(each => /ignore/.test(styleOf(each)['mso-list'] || ''));
    const label = marker ? marker.textContent.replace(/ /g, ' ').trim() : '';
    this.item(state, {
      level,
      ordered: /^\(?(\d+|[a-z]{1,5})[.)]/i.test(label),
      start: parseInt(label, 10) || 1,
    }, () => this.visitAll(element, state));
  }

  // Elements

  visitAll(element, state) {
    childrenOf(element).forEach(child => this.visit(child, state));
  }

  block(element, state) {
    this.endLine();
    this.visitAll(element, state);
    this.endLine();
  }

  /** The address of a link when it leads somewhere from here, too. */
  hrefOf(element) {
    let href = (element.getAttribute('href') || '').trim();
    const [, target] = /^https:\/\/www\.google\.com\/url\?(?:.*&)?q=([^&]+)/.exec(href) || [];
    if (target) href = decodeURIComponent(target);
    if (!/^[a-z][a-z\d+.-]*:/i.test(href) || /^(blob|about|file):/i.test(href)) return null;
    href = this.md.normalizeLink(href);
    return this.md.validateLink(href) ? href : null;
  }

  /** Slack names its emoji the way markdown does, and adds the skin tone. */
  emojiOf(name) {
    const [code] = /^:[\w+-]+:/.exec(name) || [];
    if (!code) return name;
    const [, line] = this.md.parse(code, {});
    return line.children.map(token => token.content).join('');
  }

  image(element, style, state) {
    const alt = (element.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
    const emoji = element.getAttribute('data-emoji') || element.getAttribute('data-stringify-emoji');
    let src = (element.getAttribute('src') || '').trim();
    if (emoji || /emoji|emoticon/i.test(classOf(element) + src)) {
      this.addText(this.emojiOf(emoji || alt), state);
      return;
    }
    const isDot = ['width', 'height'].some((name) => {
      const size = parseInt(element.getAttribute(name) || style[name], 10);
      return size <= 2;
    });
    if (src.startsWith('//')) src = `https:${src}`;
    if (isDot || !/^https?:\/\/\S+$/i.test(src)) return;
    if (this.nodes.image) {
      this.addInline(this.create('img', { src, alt }), state);
    } else {
      this.addText(alt || src, { ...state, href: state.href || src });
    }
  }

  callout(element, kind, state) {
    const title = childrenOf(element).find(child => child.nodeType === 1
      && /markdown-alert-title/.test(classOf(child)));
    const box = this.create('div', { 'data-callout': kind });
    this.within(box, () => childrenOf(element).forEach((child) => {
      if (child !== title) this.visit(child, state);
    }));
    if (nameOf(element) !== 'ASIDE') return;
    // The emoji was its icon, and a callout here has one already.
    let text = box.firstChild;
    while (text && text.nodeType === 1) text = text.firstChild;
    if (text) text.nodeValue = text.nodeValue.replace(/^\s*[^\w\s]+\s*/, '');
  }

  toggle(element, state) {
    const box = this.create('details', element.hasAttribute('open') ? { open: '' } : {});
    const summary = childrenOf(element).find(child => nameOf(child) === 'SUMMARY');
    this.within(box, () => {
      const title = box.appendChild(this.create('summary'));
      if (summary) this.lineOf(title, ' ', () => this.visitAll(summary, state));
      this.line = null;
      childrenOf(element).forEach((child) => {
        if (child !== summary) this.visit(child, state);
      });
    });
  }

  visit(node, state) {
    if (node.nodeType === 3) {
      this.addText(node.nodeValue, state);
      return;
    }
    const name = nameOf(node);
    if (node.nodeType !== 1 || SKIP.test(name)) return;
    const style = styleOf(node);
    if (isHidden(node, style) || /ignore/.test(style['mso-list'] || '')) return;

    const whiteSpace = style['white-space'];
    const next = {
      ...state,
      marks: marksOf(node, style, state.marks),
      keepLines: whiteSpace ? /^(pre|break)/.test(whiteSpace) : state.keepLines,
    };
    this.visitElement(node, name, style, next);
  }

  visitElement(node, name, style, state) {
    const { nodes } = this;
    const isFlat = this.separator !== null;
    if (name === 'BR') {
      this.lineBreak();
    } else if (node.getAttribute('data-stringify-type') === 'paragraph-break') {
      // Slack's empty line.
      this.endLine();
    } else if (name === 'IMG') {
      this.image(node, style, state);
    } else if (name === 'A') {
      const link = { ...state, href: this.hrefOf(node) || state.href };
      if (/^(block|flex)/.test(style.display || '')) this.block(node, link);
      else this.visitAll(node, link);
    } else if (name === 'MATH') {
      const source = node.querySelector('annotation');
      this.addText((source || node).textContent, { ...state, marks: { code: true } });
    } else if (name === 'PRE') {
      this.code(node, state);
    } else if (name === 'TABLE') {
      this.table(node, state);
    } else if (name === 'HR') {
      this.endLine();
      if (!isFlat && nodes.horizontalRule) this.box.appendChild(this.create('hr'));
    } else if (name === 'IFRAME') {
      if (!isFlat && nodes.embed) {
        this.endLine();
        this.box.appendChild(node.cloneNode(false));
      }
    } else if (/^[UO]L$/.test(name)) {
      this.list(node, state);
    } else if (name === 'LI') {
      this.listItem(node, state);
    } else if (!isFlat && this.visitBox(node, name, style, state)) {
      // Done.
    } else if (BLOCK.test(name) ? style.display !== 'inline' : /^(block|flex|grid)/.test(style.display || '')) {
      this.block(node, state);
    } else {
      this.visitAll(node, state);
    }
  }

  /** Blocks that only stand on their own. False when `node` is none. */
  visitBox(node, name, style, state) {
    const { nodes } = this;
    const [, deep] = /\blevel(\d)/.exec(style['mso-list'] || '') || [];
    if (deep && nodes.listItem) {
      this.wordItem(node, Number(deep), state);
      return true;
    }
    const level = /^H[1-6]$/.test(name) ? name[1]
      : (node.getAttribute('role') === 'heading' && node.getAttribute('aria-level'))
        || (/^MsoTitle$/.test(classOf(node)) && '1');
    if (level) {
      this.heading(node, Math.min(Number(level) || 1, 6), state);
      return true;
    }
    const kind = nodes.callout && calloutKind(node);
    if (kind) {
      this.callout(node, kind, state);
      return true;
    }
    if (name === 'BLOCKQUOTE' && nodes.blockquote) {
      this.within(this.create('blockquote'), () => this.visitAll(node, state));
      return true;
    }
    if (name === 'DETAILS' && nodes.toggle) {
      this.toggle(node, state);
      return true;
    }
    return false;
  }
}

/** `source` with only what `schema` has a place for, as a new element. */
export function cleanHtml(source, options) {
  return new Cleaner(source, options).root;
}
