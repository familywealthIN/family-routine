/**
 * What a link is about and what happens to it. No interface here: the cards,
 * the shortcuts, pasting and the typing rules all go through these.
 */
import { getMarkRange } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { AllSelection, Selection, TextSelection } from '@tiptap/pm/state';
import { keepPlain } from './plainUrls';

const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/;
const PHONE = /^\+[\d\s().-]{5,}$/;
/** `example.com/a`, `localhost:3000`; a port is what tells it from a scheme. */
const HOST = /^(([^\s/?#:@]+\.[^\s/?#:@.]{2,}|localhost)(?=$|[/?#])|[\w.-]+:\d+(?=$|[/?#]))/i;
const IN_THIS_SITE = /^(\/(?!\/)|\.{1,2}\/|[#?])/;
const HAS_SCHEME = /^(https?:\/\/[^\s/]|(?!https?:)[a-z][a-z\d+.-]*:\S+$)/i;

function withScheme(address) {
  if (/^(tel|sms):/i.test(address)) return address.replace(/\s+/g, '');
  if (HOST.test(address)) return `https://${address}`;
  if (HAS_SCHEME.test(address) || IN_THIS_SITE.test(address)) return address;
  if (/^\/\/[^\s/]/.test(address)) return `https:${address}`;
  if (EMAIL.test(address)) return `mailto:${address}`;
  if (PHONE.test(address)) return `tel:${address.replace(/[^\d+]/g, '')}`;
  return '';
}

/**
 * What a person typed as an address, as a link target, or '' when it is not
 * one. Goes through the same check as links read from markdown, so
 * `javascript:` and its relatives never get in.
 */
export function toHref(md, input) {
  // Browsers ignore control characters in an address: `java\nscript:` runs.
  // eslint-disable-next-line no-control-regex
  const address = String(input || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const full = withScheme(address);
  const href = full && md.normalizeLink(full);
  return href && md.validateLink(href) ? href : '';
}

/** A link target as a person reads it: no `mailto:`, no `%C3%A9`. */
export function readable(md, href) {
  return md.normalizeLinkText(href || '').replace(/^(mailto|tel|sms):/i, '');
}

/** The link around or beside `$pos`: `{ from, to, href, title }`, or null. */
export function linkAt($pos) {
  const type = $pos.doc.type.schema.marks.link;
  const range = getMarkRange($pos, type);
  if (!range) return null;
  const { attrs } = $pos.doc.nodeAt(range.from).marks.find(mark => mark.type === type);
  return { ...range, href: attrs.href, title: attrs.title };
}

/** The link the cursor is within: not just before it, nor just after. */
export function linkAroundCursor({ selection }) {
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const link = linkAt(selection.$from);
  return link && link.from < selection.from && selection.from < link.to ? link : null;
}

/** The link shown by `element` or something it is in; null for other anchors. */
export function linkFromDom(view, element) {
  const anchor = element.closest && element.closest('a[href]');
  if (!anchor || !view.dom.contains(anchor)) return null;
  return linkAt(view.state.doc.resolve(view.posAtDOM(anchor, 0)));
}

/** The selected range without the spaces at its ends, which nobody links. */
function trimmed(doc, from, to) {
  const spaces = (text, pattern) => pattern.exec(text)[0].length;
  const text = doc.textBetween(from, to, '\n', '￼');
  if (!text.trim() || text.length !== to - from) return { from, to };
  return { from: from + spaces(text, /^\s*/), to: to - spaces(text, /\s*$/) };
}

/**
 * What adding or editing a link would act on: `{ from, to, link }`, where
 * `link` is null for a new one. Null where there can be no link.
 */
export function linkTarget({ doc, selection }) {
  if (!(selection instanceof TextSelection || selection instanceof AllSelection)) return null;
  const { empty, $from } = selection;
  if (empty) {
    if (!$from.parent.type.allowsMarkType(doc.type.schema.marks.link)) return null;
    const link = linkAt($from);
    return link ? { from: link.from, to: link.to, link } : { from: $from.pos, to: $from.pos, link };
  }
  const { from, to } = trimmed(doc, selection.from, selection.to);
  let linkable = false;
  doc.nodesBetween(from, to, (node, pos, parent) => {
    if (node.isText && parent.type.allowsMarkType(doc.type.schema.marks.link)) linkable = true;
    return !linkable;
  });
  if (!linkable) return null;
  const link = linkAt(doc.resolve(from + 1));
  // Part of a link stands for all of it; anything wider becomes a new link.
  return link && link.from <= from && to <= link.to
    ? { from: link.from, to: link.to, link }
    : { from, to, link: null };
}

/** URLs in the textblock around `pos`, with their places in the document. */
function urlsAround(md, doc, pos) {
  const $pos = doc.resolve(pos);
  const text = $pos.parent.textBetween(0, $pos.parent.content.size, null, '￼');
  return (md.linkify.match(text) || []).map(url => ({
    from: $pos.start() + url.index,
    to: $pos.start() + url.lastIndex,
    text: url.text,
    href: md.normalizeLink(url.url),
  }));
}

/** Whether `text` is one address and nothing else. */
export function isAddress(md, text) {
  const [url] = md.linkify.match(text) || [];
  return !!url && url.index === 0 && url.lastIndex === text.length;
}

/** A link whose text is only its address, which markdown writes bare. */
export function showsAddress(md, doc, { from, to, href }) {
  const text = doc.textBetween(from, to);
  return text === href || urlsAround(md, doc, from)
    .some(url => url.from === from && url.to === to && url.href === href);
}

/**
 * Points `target` (see `linkTarget`) at `href`, showing `text` when given. The
 * cursor goes after the link, outside it.
 */
export function applyLink(editor, { from, to, link }, { href, text = '' }) {
  const { state, view } = editor;
  const { schema } = state;
  // Undone on its own, not with the words typed just before.
  const tr = closeHistory(state.tr);
  const type = schema.marks.link;
  let end = to;
  if (text && text !== state.doc.textBetween(from, to, '\n', '￼')) {
    const around = from < to ? state.doc.nodeAt(from).marks : state.storedMarks || state.doc.resolve(from).marks();
    const marks = around.filter(mark => mark.type !== type && mark.type !== schema.marks.escaped);
    tr.replaceWith(from, to, schema.text(text, marks));
    end = from + text.length;
  }
  tr.removeMark(from, end, type);
  tr.removeMark(from, end, schema.marks.escaped);
  // An address that shows itself links by itself, without the brackets.
  if (!showsAddress(editor.markdown.md, tr.doc, { from, to: end, href })) {
    tr.addMark(from, end, type.create({ href, title: link ? link.title : null }));
  }
  tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
  view.dispatch(tr.scrollIntoView());
}

/**
 * Leaves the text and takes the link off it. Text that is itself an address
 * would link right back, so it is marked to stay plain; see plainUrls.js.
 */
export function removeLink(editor, { from, to }) {
  const { state, view } = editor;
  const tr = closeHistory(state.tr).removeMark(from, to, state.schema.marks.link);
  urlsAround(editor.markdown.md, tr.doc, from)
    .filter(url => url.from < to && url.to > from)
    .forEach(url => keepPlain(tr, url));
  view.dispatch(tr);
}

/** Opens a link in a new tab, if it is one that is safe to follow. */
export function openLink(md, href) {
  if (!md.validateLink(href)) return;
  // Through an anchor, so that mail and phone links do not leave an empty tab.
  const anchor = document.createElement('a');
  anchor.href = href;
  if (/^https?:/i.test(anchor.href)) anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  // Never in the page, where a dialog would take this for a click outside it.
  anchor.click();
}
