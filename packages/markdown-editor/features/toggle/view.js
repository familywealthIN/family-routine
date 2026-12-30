import { markedQuotes } from '../../core/markdown/markedQuotes';
import './style.css';

/** `[!toggle]- Title` is closed, `[!toggle]+ Title` is open, as in Obsidian. */
const MARKER = /^\[!toggle\]([-+])(?:\s+(.*))?$/i;

/**
 * What a reader opened or closed in each view, by title and order. Only where
 * it differs from the source, so that a change to the source still shows.
 */
const choices = new WeakMap();

/** Calls `visit(toggle, key)` for every toggle in `root`. */
function eachToggle(root, visit) {
  const counts = {};
  Array.from(root.querySelectorAll('.rn-md-toggle')).forEach((toggle) => {
    const title = toggle.firstElementChild.textContent;
    counts[title] = (counts[title] || 0) + 1;
    visit(toggle, `${counts[title]} ${title}`);
  });
}

export default {
  name: 'toggle',

  markdownIt(md) {
    markedQuotes(md, {
      name: 'toggle',
      read: (line) => {
        const [found, sign, title] = MARKER.exec(line) || [];
        return found ? { meta: { open: sign === '+' }, title: (title || '').trim() } : null;
      },
    });
  },

  markdownItView(md) {
    const { rules } = md.renderer;
    rules.toggle_open = (tokens, index) => (
      `<details class="rn-md-toggle"${tokens[index].meta.open ? ' open' : ''}>\n`
    );
    rules.toggle_close = () => '</details>\n';
    rules.toggle_title_open = () => '<summary class="rn-md-toggle__title">'
      + '<span class="rn-md-toggle__arrow" aria-hidden="true"><span class="rn-md-icon">arrow_right</span></span>';
    rules.toggle_title_close = (tokens, index) => {
      const isEmpty = tokens[index + 1].type === 'toggle_close';
      return `</summary>\n${isEmpty ? '<p class="rn-md-toggle__empty">Empty</p>\n' : ''}`;
    };
  },

  /**
   * The text is drawn again whenever it changes, for one when a to-do inside a
   * toggle is ticked. What the reader had open must stay open.
   */
  mount(root) {
    const chosen = choices.get(root) || {};
    choices.set(root, chosen);
    const written = new Map();
    eachToggle(root, (toggle, key) => {
      written.set(toggle, toggle.open);
      if (key in chosen) toggle.open = chosen[key];
    });
    const remember = ({ target }) => eachToggle(root, (toggle, key) => {
      if (toggle !== target) return;
      if (toggle.open === written.get(toggle)) delete chosen[key];
      else chosen[key] = toggle.open;
    });
    // `toggle` does not bubble.
    root.addEventListener('toggle', remember, true);
    return () => root.removeEventListener('toggle', remember, true);
  },
};
