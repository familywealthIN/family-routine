/** How lists read from and write to markdown. */
import { isItem, isList } from './structure';

const LAST_NUMBER = 999999999;

const isBlank = node => node.type.name === 'paragraph' && node.childCount === 0;

export const tokens = {
  bullet_list: { block: 'bulletList' },
  ordered_list: {
    block: 'orderedList',
    getAttrs: (token) => {
      const start = token.attrGet('start');
      return { start: start === null ? 1 : Number(start) };
    },
  },
  todo_list: { block: 'taskList' },
};

export const handlers = {
  list_item_open(state, token) {
    const { listItem, taskItem } = state.schema.nodes;
    if (token.meta) state.openNode(taskItem, { checked: token.meta.checked });
    else state.openNode(listItem);
  },
  list_item_close: state => state.closeNode(),
};

/** Writes an item's blocks after its first line. */
function writeRest(state, item) {
  const line = item.firstChild;
  const rest = item.copy(item.content.cut(line.nodeSize));
  let empties = 0;
  while (empties < rest.childCount && isBlank(rest.child(empties))) empties += 1;
  if (empties === rest.childCount) return;
  state.closeBlock(line);
  state.flushClose(state.writer.gap(line, rest.child(empties), empties, item).length);
  state.renderContent(rest);
}

/**
 * The item from its first block with something in it. A marker alone on its
 * line takes what is below it as the item's text, so these are the same.
 */
function withoutEmptyStart(state, item, marker) {
  const isEmpty = node => node.type.name === 'paragraph' && !state.writer.inline(node, marker);
  let from = 0;
  let index = 0;
  while (index < item.childCount && isEmpty(item.child(index))) {
    from += item.child(index).nodeSize;
    index += 1;
  }
  return index < item.childCount ? item.cut(from) : item.cut(0, item.firstChild.nodeSize);
}

function writeItem(state, original, marker) {
  const isTodo = original.type.name === 'taskItem';
  const item = isTodo ? original : withoutEmptyStart(state, original, marker);
  const line = item.firstChild;
  const isText = line.type.name === 'paragraph';
  // `- ---` is a rule, not an item with one in it.
  const startsBelow = line.type.name === 'horizontalRule' || isList(line);
  const hasLine = isText ? !!state.writer.inline(line, marker) : !startsBelow;
  const indent = ' '.repeat(isTodo ? 2 : marker.length);
  state.wrapBlock(indent, hasLine ? marker : marker.trim(), item, () => {
    if (isText) {
      state.renderText(line, { after: marker });
      writeRest(state, item);
    } else {
      if (startsBelow) {
        state.closeBlock(line);
        state.flushClose(1);
      }
      state.renderContent(item);
    }
  });
}

/** Always tight: one newline between items. */
const listWriter = markerOf => (state, list) => {
  const { alternate } = state;
  list.forEach((item, offset, index) => {
    if (index) state.flushClose(1);
    writeItem(state, item, markerOf({ list, item, index, alternate }));
  });
};

export const nodes = {
  bulletList: listWriter(({ alternate }) => (alternate ? '* ' : '- ')),
  orderedList: listWriter(({ list, index, alternate }) => (
    `${Math.min(list.attrs.start + index, LAST_NUMBER)}${alternate ? ')' : '.'} `
  )),
  taskList: listWriter(({ item, alternate }) => (
    `${alternate ? '*' : '-'} [${item.attrs.checked ? 'x' : ' '}] `
  )),
};

/**
 * Whether markdown sees a list right under a line of text. It does not when
 * the first marker stands alone or the numbers do not start at 1.
 */
function showsUnderText(list) {
  if (list.type.name === 'taskList') return true;
  if (list.type.name === 'orderedList' && list.attrs.start !== 1) return false;
  const line = list.firstChild.firstChild;
  return !isList(line) && line.textContent.trim() !== '';
}

const isUnnumbered = node => /^(bullet|task)List$/.test(node.type.name);

export function gap(previous, node, parent) {
  if (!isList(node)) return 0;
  // Bullets and to-dos side by side are one list in markdown.
  if (previous.type !== node.type && isUnnumbered(previous) && isUnnumbered(node)) return 1;
  const isUnderText = isItem(parent) && previous.type.name === 'paragraph';
  return isUnderText && showsUnderText(node) ? 1 : 0;
}

export const alternating = ['bulletList', 'orderedList', 'taskList'];
