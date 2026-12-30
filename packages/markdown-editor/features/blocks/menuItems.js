/** The rows of the block menu, and which of them a search finds. */
import { formatShortcut } from '../../core/ui';
import { canTurn, commonKind } from './actions';
import {
  deleteBlocks, duplicateBlocks, moveDown, moveUp,
} from './commands';

/** `command` for what is a transaction; BlockMenu.vue does the rest. */
const ACTIONS = [
  {
    id: 'turn', title: 'Turn into', icon: 'autorenew', keywords: ['change', 'convert', 'type'],
  },
  {
    id: 'add', title: 'Add below', icon: 'add', keywords: ['insert', 'new', 'line'],
  },
  {
    id: 'duplicate', title: 'Duplicate', icon: 'control_point_duplicate', shortcut: 'Mod-d', command: duplicateBlocks,
  },
  {
    id: 'copy', title: 'Copy as markdown', icon: 'content_copy', keywords: ['clipboard', 'export'],
  },
  {
    id: 'up', title: 'Move up', icon: 'arrow_upward', shortcut: 'Mod-Shift-ArrowUp', command: moveUp,
  },
  {
    id: 'down', title: 'Move down', icon: 'arrow_downward', shortcut: 'Mod-Shift-ArrowDown', command: moveDown,
  },
  {
    id: 'delete', title: 'Delete', icon: 'delete_outline', shortcut: 'Del', keywords: ['remove'], danger: true, command: deleteBlocks,
  },
];

const words = text => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Every word typed begins a word of the row. */
function isFound(query, { title, keywords = [] }) {
  const own = words([title, ...keywords].join(' '));
  return words(query).every(word => own.some(other => other.startsWith(word)));
}

/** Titles that begin with what was typed come first. */
function search(query, items) {
  const typed = query.trim().toLowerCase();
  const isPrefix = ({ title }) => title.toLowerCase().startsWith(typed);
  const found = items.filter(item => isFound(query, item));
  return found.filter(isPrefix).concat(found.filter(item => !isPrefix(item)));
}

export function menuItems({
  state, kinds, query, page, isTouch,
}) {
  const shortcut = item => (isTouch ? '' : formatShortcut(item.shortcut));
  const isText = canTurn(state);
  const current = commonKind(state, kinds);
  const kindRows = kinds.filter(kind => kind.turnInto).map(kind => ({
    id: `kind-${kind.id}`,
    title: kind.title,
    keywords: kind.keywords,
    icon: kind.icon,
    glyph: kind.glyph,
    shortcut: shortcut(kind),
    active: kind === current,
    disabled: !isText,
    group: 'Turn into',
    kind,
  }));
  if (page === 'turn') return search(query, kindRows.map(row => ({ ...row, group: '' })));

  const actions = ACTIONS.map(item => ({
    ...item,
    shortcut: item.id === 'turn' ? '›' : shortcut(item),
    disabled: item.id === 'turn' ? !isText : !!item.command && !item.command(state),
  }));
  return query.trim()
    ? search(query, actions).concat(isText ? search(query, kindRows) : []) : actions;
}
