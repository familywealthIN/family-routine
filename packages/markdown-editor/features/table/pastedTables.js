/**
 * Tables from other apps, made to fit before the editor reads them: a cell
 * holds one paragraph, there are no merged cells, and no table in a table.
 */
const BLOCKS = 'address,article,aside,blockquote,dd,div,dl,dt,figure,figcaption,footer,h1,h2,h3,'
  + 'h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,ul';

/** More merged cells than this are a mistake, or an attack. */
const MAX_SPAN = 100;

const all = (root, selector) => Array.from(root.querySelectorAll(selector));
const isBreak = node => !!node && node.nodeName === 'BR';
const isBlank = node => node.nodeType === 8 || (node.nodeType === 3 && !node.data.trim());

function unwrap(element) {
  while (element.firstChild) element.parentNode.insertBefore(element.firstChild, element);
  element.remove();
}

/** The next node in the order of the text that is not inside `node`. */
function following(node, root, side) {
  let at = node;
  while (at !== root && !at[side]) at = at.parentNode;
  return at === root ? null : at[side];
}

/** What is next to `node` on the screen, or null at the edge of the cell. */
function neighbour(node, cell, side) {
  const [next, inner] = side < 0
    ? ['previousSibling', 'lastChild'] : ['nextSibling', 'firstChild'];
  let at = following(node, cell, next);
  while (at) {
    if (isBreak(at) || at.nodeName === 'IMG') return at;
    if (at.firstChild) at = at[inner];
    else if (at.nodeType === 3 && !isBlank(at)) return at;
    else at = following(at, cell, next);
  }
  return null;
}

/** Blocks in a cell become lines, with a break between two of them. */
function flattenCell(cell) {
  const document = cell.ownerDocument;
  const edges = [];
  all(cell, BLOCKS).reverse().forEach((block) => {
    [block, block.nextSibling].forEach((place) => {
      const edge = document.createElement('br');
      block.parentNode.insertBefore(edge, place);
      edges.push(edge);
    });
    unwrap(block);
  });
  edges.forEach((edge) => {
    const before = neighbour(edge, cell, -1);
    const after = neighbour(edge, cell, 1);
    if (!before || !after || isBreak(before) || isBreak(after)) edge.remove();
  });
}

/** A table in a cell: a line for each of its rows. */
function flattenInner(table) {
  Array.from(table.rows).forEach((row) => {
    const line = table.ownerDocument.createElement('p');
    Array.from(row.cells).forEach((cell, index) => {
      if (index) line.append(' ');
      while (cell.firstChild) line.append(cell.firstChild);
    });
    table.parentNode.insertBefore(line, table);
  });
  table.remove();
}

const spanOf = (cell, name) => (
  Math.min(MAX_SPAN, Math.max(1, parseInt(cell.getAttribute(name), 10) || 1))
);

/** Takes merged cells apart: the text stays in the first, the rest are empty. */
function splitMerged(table) {
  const taken = [];
  Array.from(table.rows).forEach((row, rowIndex) => {
    const cells = Array.from(row.cells);
    const inRow = taken[rowIndex] || [];
    let column = 0;
    const addEmpty = before => row.insertBefore(table.ownerDocument.createElement('td'), before);
    const fillTaken = (before) => {
      for (; inRow[column]; column += 1) addEmpty(before);
    };
    cells.forEach((cell) => {
      fillTaken(cell);
      const width = spanOf(cell, 'colspan');
      const height = spanOf(cell, 'rowspan');
      for (let below = 1; below < height; below += 1) {
        const marks = taken[rowIndex + below] || [];
        taken[rowIndex + below] = marks;
        for (let i = 0; i < width; i += 1) marks[column + i] = true;
      }
      for (let i = 1; i < width; i += 1) addEmpty(cell.nextSibling);
      column += width;
      cell.removeAttribute('colspan');
      cell.removeAttribute('rowspan');
    });
    fillTaken(null);
  });
}

function moveCaption(table) {
  const { caption } = table;
  if (!caption) return;
  const line = table.ownerDocument.createElement('p');
  while (caption.firstChild) line.append(caption.firstChild);
  caption.remove();
  table.parentNode.insertBefore(line, table);
}

/** `html` with its tables as they can be kept. */
export function flattenTables(html) {
  if (!/<table/i.test(html)) return html;
  // A document of its own, in which nothing runs or loads.
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  all(body, 'td table, th table').reverse().forEach(flattenInner);
  all(body, 'table').forEach((table) => {
    moveCaption(table);
    splitMerged(table);
    all(table, 'td, th').forEach(flattenCell);
  });
  return body.innerHTML;
}
