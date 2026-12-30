/**
 * The HTML of a copy. The nodes' own HTML is made for our editors; mail, chat
 * and word processors want simpler things, so it is tidied on the way out and
 * put back on the way in.
 */
import { DOMSerializer } from '@tiptap/pm/model';

const OURS = 'data-rn-copy';

/**
 * Whether `html` is as one of our editors wrote it. When it went through
 * another app, or through a browser that cleans what comes from elsewhere, it
 * has styles on it, and is read like anything else.
 */
export const isOurs = html => html.includes(OURS) && !/<[^>]+\sstyle=/i.test(html);

const all = (root, selector) => Array.from(root.querySelectorAll(selector));

/** Another element around the same children, with some of the attributes. */
function rename(element, tag, names) {
  const next = element.ownerDocument.createElement(tag);
  names.forEach((name) => {
    if (element.hasAttribute(name)) next.setAttribute(name, element.getAttribute(name));
  });
  while (element.firstChild) next.appendChild(element.firstChild);
  element.replaceWith(next);
  return next;
}

export function unwrap(element) {
  element.replaceWith(...Array.from(element.childNodes));
}

/** `<li><p>` has a gap around each line in most apps. */
function unwrapOnlyLine(holder) {
  const [first] = Array.from(holder.children).filter(child => child.tagName !== 'INPUT');
  if (!first || first.tagName !== 'P' || !first.firstChild) return;
  const next = first.nextElementSibling;
  if (!next || /^[UO]L$/.test(next.tagName)) unwrap(first);
}

const EMBED = ['src', 'title', 'width', 'height'];

function tidy(root) {
  all(root, 'a').forEach((link) => {
    link.removeAttribute('target');
    link.removeAttribute('rel');
  });
  all(root, '.rn-md-todo__body, .rn-md-table').forEach(unwrap);
  all(root, 'li, th, td').forEach(unwrapOnlyLine);
  all(root, 'colgroup').forEach(element => element.remove());
  all(root, 'table').forEach((table) => {
    // Without it, a table has no lines in mail and in word processors.
    table.setAttribute('border', '1');
    table.removeAttribute('style');
  });
  all(root, 'td, th').forEach((cell) => {
    const [, side] = /text-align:\s*(\w+)/.exec(cell.getAttribute('style') || '') || [];
    if (side) cell.setAttribute('align', side);
    cell.removeAttribute('style');
    ['colspan', 'rowspan'].forEach((name) => {
      if (cell.getAttribute(name) === '1') cell.removeAttribute(name);
    });
  });
  all(root, 'div[data-callout]').forEach(box => rename(box, 'blockquote', ['data-callout']));
  all(root, 'iframe').forEach((frame) => {
    const src = frame.getAttribute('src') || '';
    const link = root.ownerDocument.createElement('a');
    link.setAttribute('href', src);
    link.textContent = frame.getAttribute('title') || src;
    EMBED.forEach((name) => {
      if (frame.hasAttribute(name)) link.setAttribute(`data-embed-${name}`, frame.getAttribute(name));
    });
    const line = root.ownerDocument.createElement('p');
    line.appendChild(link);
    frame.replaceWith(line);
  });
  // Mail drops what is inside a closed one.
  all(root, 'details:not([open])').forEach((details) => {
    details.setAttribute('open', '');
    details.setAttribute('data-closed', '');
  });
  all(root, '[class]').forEach((element) => {
    if (!/^language-/.test(element.className)) element.removeAttribute('class');
  });
}

/** Undoes what `tidy` did to things that only our editors have. */
export function restore(root) {
  all(root, 'blockquote[data-callout]').forEach((box) => {
    rename(box, 'div', ['data-callout', 'data-pm-slice']);
  });
  all(root, 'a[data-embed-src]').forEach((link) => {
    const frame = link.ownerDocument.createElement('iframe');
    EMBED.forEach((name) => {
      const value = link.getAttribute(`data-embed-${name}`);
      if (value !== null) frame.setAttribute(name, value);
    });
    frame.setAttribute('data-rn-embed', '');
    const line = link.parentNode;
    if (line.hasAttribute('data-pm-slice')) {
      frame.setAttribute('data-pm-slice', line.getAttribute('data-pm-slice'));
    }
    line.replaceWith(frame);
  });
  all(root, 'details[data-closed]').forEach(details => details.removeAttribute('open'));
  return root;
}

export function createClipboardSerializer(schema) {
  const { nodes, marks } = DOMSerializer.fromSchema(schema);
  const serializer = new DOMSerializer(nodes, marks);
  serializer.serializeFragment = (fragment, options, target) => {
    const made = DOMSerializer.prototype.serializeFragment.call(serializer, fragment, options, target);
    // The nodes call this for what is inside them; only the whole is tidied.
    if (target) return made;
    const root = options.document.createElement('div');
    root.appendChild(made);
    tidy(root);
    if (fragment.firstChild && fragment.firstChild.isInline) {
      // ProseMirror leaves its mark on an element, and text has none.
      const span = options.document.createElement('span');
      while (root.firstChild) span.appendChild(root.firstChild);
      root.appendChild(span);
    }
    // Other editors are made with ProseMirror, too, and mark theirs the same.
    if (root.firstElementChild) root.firstElementChild.setAttribute(OURS, '');
    const result = options.document.createDocumentFragment();
    while (root.firstChild) result.appendChild(root.firstChild);
    return result;
  };
  return serializer;
}
