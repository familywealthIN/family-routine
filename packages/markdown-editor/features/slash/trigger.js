/**
 * Which menu is asked for, and with what words, as the document changes.
 *
 * A trigger begins when its character is typed, and only then: not when text
 * with one is pasted, undone into place or clicked on. It is followed through
 * later edits by position and gone for good once dismissed, so Escape leaves
 * the typed text alone and nothing reopens over it.
 */
import { PluginKey } from '@tiptap/pm/state';
import { isHistoryTransaction } from '@tiptap/pm/history';

/**
 * Its state is Suggestion's (`active` is true while a menu shows) plus
 * `trigger`: `{ menu, from, to, opened, query, items, hit }`, where `opened`
 * means by a button, with no character typed, and `hit` is how long the query
 * was when something last matched.
 */
export const slashKey = new PluginKey('slash');

/** Closed after this many more characters that match nothing. */
const PATIENCE = 3;

/** Stands for a line break, an inline image and the like in a line's text. */
const LEAF = '￼';

function atTrigger(doc, from, { char }, opened) {
  return opened || doc.textBetween(from, from + 1, LEAF, LEAF) === char;
}

/** Fills in what the trigger now asks for, or null when it is over. */
function read(trigger, menus, { doc, selection }) {
  const menu = menus[trigger.menu];
  const start = trigger.from + (trigger.opened ? 0 : 1);
  if (trigger.to > doc.content.size || !doc.resolve(trigger.from).parent.isTextblock
    || !atTrigger(doc, trigger.from, menu, trigger.opened)) return null;
  if (selection.head < start || selection.head > trigger.to) return null;

  const query = doc.textBetween(start, trigger.to, LEAF, LEAF);
  if (query.includes(LEAF) || /^\s/.test(query)) return null;
  if (menu.oneWord && !trigger.opened && /\s/.test(query)) return null;
  const items = query === trigger.query ? trigger.items : menu.search(query, trigger.opened);
  const hit = items.length ? query.length : Math.min(trigger.hit, query.length);
  if (!items.length && (/\s$/.test(query) || query.length - hit > PATIENCE)) return null;
  return { ...trigger, query, items, hit };
}

/** Was the character before `pos` put there by this transaction? */
const isNew = (tr, pos) => tr.mapping.invert().mapResult(pos - 1, 1).deletedAfter;

function begin(tr, menus) {
  const { selection } = tr;
  const { $from } = selection;
  if (!tr.docChanged || !selection.empty || !$from.parent.isTextblock || !$from.parentOffset) return null;
  if (/^(paste|drop|cut)$/.test(tr.getMeta('uiEvent')) || isHistoryTransaction(tr)
    || tr.getMeta('addToHistory') === false) return null;
  const typed = $from.nodeBefore;
  if (!typed.isText || $from.parent.type.spec.code || typed.marks.some(mark => mark.type.spec.code)) return null;

  const char = typed.text.slice(-1);
  const id = Object.keys(menus).find(name => menus[name].char === char);
  if (!id || !isNew(tr, $from.pos) || !menus[id].allowed($from)) return null;
  const previous = $from.parent.textBetween(0, $from.parentOffset - 1, LEAF, LEAF).slice(-1);
  if (previous && previous !== LEAF && !menus[id].after.test(previous)) return null;
  return read({ menu: id, from: $from.pos - 1, to: $from.pos, opened: false, hit: 0 }, menus, tr);
}

/** The trigger after `tr`, given the one before it. */
export function nextTrigger(tr, previous, menus, view) {
  const { exit, open } = tr.getMeta(slashKey) || {};
  if (exit) return null;
  if (open) {
    const { from } = tr.selection;
    return read({ menu: open, from, to: from, opened: true, hit: 0 }, menus, tr);
  }
  // Focus went elsewhere in the page. Switching windows is not that.
  if (tr.getMeta('blur') && document.activeElement !== view.dom) return null;
  if (!tr.selection.empty && !view.composing) return null;

  let trigger = null;
  if (previous) {
    const from = tr.mapping.mapResult(previous.from, -1);
    // With no character of its own, a trigger ends where its place is deleted.
    if (!previous.opened || !from.deletedBefore) {
      trigger = read({ ...previous, from: from.pos, to: tr.mapping.map(previous.to, 1) }, menus, tr);
    }
  }
  return trigger && trigger.items.length ? trigger : begin(tr, menus) || trigger;
}
