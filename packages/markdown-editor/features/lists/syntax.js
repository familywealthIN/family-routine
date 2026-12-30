/** `[ ]` or `[x]` at the start of an item's text. */
const MARKER = /^\[([ xX])\](?:\s+|$)/;

const LISTS = /^(bullet|ordered|todo)_list_open$/;

/**
 * markdown-it plugin: to-dos, and lists of one kind each.
 *
 * Markdown lets one list mix plain items and to-dos. Here a list is all
 * bullets or all to-dos, so a mixed one becomes several side by side, each
 * with its own place in the source. An item keeps its token
 * (`list_item_open`), with `meta: { checked, line }` when it is a to-do.
 *
 * Every item also starts with a paragraph of its own, even if it is empty or
 * the list is tight, so that both sides have the same elements to style.
 */
export function lists(md) {
  md.core.ruler.after('block', 'rn_lists', (state) => {
    if (state.inlineMode) return;
    const { Token, tokens } = state;
    const out = [];
    const parents = [];

    const blankLine = (level, map = null) => {
      const token = new Token('rn_blank', 'p', 0);
      return Object.assign(token, { block: true, level, map });
    };

    /** Takes `[x] ` off the item's text. Null when it is not a to-do. */
    const takeMarker = (index) => {
      const [paragraph, inline] = tokens.slice(index + 1, index + 3);
      if (!paragraph || paragraph.type !== 'paragraph_open') return null;
      const [marker, box] = MARKER.exec(inline.content) || [];
      if (!marker) return null;
      inline.content = inline.content.slice(marker.length);
      return { checked: box !== ' ', line: paragraph.map[0] };
    };

    /** Ends the list where a different kind of item starts and opens another. */
    const splitList = (list, item) => {
      const { open } = list;
      const close = new Token('bullet_list_close', 'ul', -1);
      out.push(Object.assign(close, { block: true, level: open.level, type: list.close }));
      const next = new Token('bullet_list_open', 'ul', 1);
      Object.assign(next, {
        block: true, level: open.level, markup: open.markup, map: [item.map[0], open.map[1]],
      });
      open.map = [open.map[0], item.map[0]];
      list.open = next;
      out.push(next);
    };

    const addItem = (item, index) => {
      const list = parents[parents.length - 1];
      const isBullets = list.open.tag === 'ul';
      const todo = isBullets ? takeMarker(index) : null;
      if (isBullets) {
        const kind = todo ? 'todo_list' : 'bullet_list';
        if (list.close && list.close !== `${kind}_close`) splitList(list, item);
        list.open.type = `${kind}_open`;
        list.close = `${kind}_close`;
      }
      item.meta = todo;
      out.push(item);
      parents.push({ item, todo });
    };

    let skipTo = 0;
    tokens.forEach((token, index) => {
      if (index < skipTo) return;
      const parent = parents[parents.length - 1] || {};
      const isFirst = !!parent.item && out[out.length - 1] === parent.item;

      if (token.type === 'list_item_open') {
        addItem(token, index);
        return;
      }
      if (token.type === 'list_item_close') {
        if (isFirst) out.push(blankLine(token.level + 1));
        token.meta = parent.todo;
      } else if (isFirst && LISTS.test(token.type)) {
        out.push(blankLine(token.level));
      } else if (parent.item && token.type === 'paragraph_open') {
        token.hidden = false;
        tokens[index + 2].hidden = false;
        if (!tokens[index + 1].content) {
          out.push(blankLine(token.level, token.map));
          skipTo = index + 3;
          return;
        }
      } else if (parent.close && token.nesting < 0) {
        token.type = parent.close;
      }

      if (token.nesting > 0) parents.push({ open: token });
      else if (token.nesting < 0) parents.pop();
      out.push(token);
    });
    state.tokens = out;
  });
}
