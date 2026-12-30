/** Tables from another app as plain rows of cells. */
import { styleOf } from './styles';

const alignOf = (cell) => {
  const align = styleOf(cell)['text-align'] || (cell.getAttribute('align') || '').toLowerCase();
  return /^(center|right)$/.test(align) ? align : '';
};

/** Whether the table is only there to put things in their place. */
export function isLayout(table) {
  const cells = Array.from(table.rows).reduce((sum, row) => sum + row.cells.length, 0);
  return cells < 2 || /^(presentation|none)$/.test(table.getAttribute('role') || '')
    || !!table.querySelector('table');
}

/**
 * Rows of `{ source, align }`, all of one length. A merged cell has its text
 * in the first place it covers, and nothing in the others.
 */
export function cellsOf(table) {
  const grid = Array.from(table.rows).map(() => []);
  Array.from(table.rows).forEach((row, top) => {
    let left = 0;
    Array.from(row.cells).forEach((cell) => {
      while (grid[top][left]) left += 1;
      const height = Math.max(1, Math.min(cell.rowSpan || 1, grid.length - top));
      const width = Math.max(1, Math.min(cell.colSpan || 1, 100));
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) grid[top + y][left + x] = {};
      }
      grid[top][left] = { source: cell, align: alignOf(cell) };
      left += width;
    });
  });
  const width = grid.reduce((most, row) => Math.max(most, row.length), 0);
  const columns = Array.from({ length: width }, (none, x) => x);
  // Markdown aligns a column as a whole: when all that is below the header is.
  const aligns = columns.map((x) => {
    const sides = grid.slice(1).map(row => row[x]).filter(cell => cell && cell.source)
      .map(cell => cell.align);
    return sides.length && sides.every(side => side === sides[0]) ? sides[0] : '';
  });
  return grid.filter(row => row.length).map(row => columns.map(x => ({
    source: row[x] && row[x].source, align: aligns[x],
  })));
}
