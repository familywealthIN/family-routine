/**
 * Every feature there is, for tests of how tables get along with the others.
 * Taken from the folders, so a new feature is in here without a word about it.
 */
import fs from 'fs';
import path from 'path';

const folder = path.join(__dirname, '../..');

const load = file => fs.readdirSync(folder)
  .filter(name => fs.existsSync(path.join(folder, name, file)))
  // eslint-disable-next-line global-require, import/no-dynamic-require
  .map(name => require(path.join(folder, name, file)).default);

export default load('index.js');

/** The same for the read-only view. */
export const everyView = load('view.js');
