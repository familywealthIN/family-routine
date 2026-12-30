/** GitHub's five kinds of alert, in its order. */
export const kinds = [
  { id: 'note', title: 'Note', icon: 'info' },
  { id: 'tip', title: 'Tip', icon: 'lightbulb' },
  { id: 'important', title: 'Important', icon: 'announcement' },
  { id: 'warning', title: 'Warning', icon: 'warning' },
  { id: 'caution', title: 'Caution', icon: 'report' },
];

export const kindOf = id => kinds.find(kind => kind.id === id) || kinds[0];

/** The kind named in `[!note]`, in any letter case, or null. */
export function readKind(text) {
  const name = (/^\[!(\w+)\]\s*$/.exec(text) || [])[1];
  return kinds.find(({ id }) => id === (name || '').toLowerCase()) || null;
}
