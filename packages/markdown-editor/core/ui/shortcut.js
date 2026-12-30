const isMac = () => typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform);

const MAC = {
  Mod: '⌘', Alt: '⌥', Shift: '⇧', Ctrl: '⌃', Enter: '↵', ArrowUp: '↑', ArrowDown: '↓',
};
const OTHER = { Mod: 'Ctrl', ArrowUp: '↑', ArrowDown: '↓' };

/** `Mod-Shift-s` as it is printed on this machine's keyboard. */
export function formatShortcut(shortcut) {
  if (!shortcut) return '';
  const names = isMac() ? MAC : OTHER;
  return shortcut.split('-')
    .map(key => names[key] || (key.length === 1 ? key.toUpperCase() : key))
    .join(isMac() ? '' : '+');
}
