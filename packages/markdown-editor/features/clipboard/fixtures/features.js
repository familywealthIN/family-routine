/**
 * The other features, as far as they are there. The clipboard has to work
 * with any set of them, and these tests must not fail for one that is not
 * finished, or was taken out.
 */
const load = {
  lists: [() => require('../../lists'), () => require('../../lists/view')],
  table: [() => require('../../table'), () => require('../../table/view')],
  code: [() => require('../../code'), () => require('../../code/view')],
  callout: [() => require('../../callout'), () => require('../../callout/view')],
  toggle: [() => require('../../toggle'), () => require('../../toggle/view')],
  media: [() => require('../../media'), () => require('../../media/view')],
  toolbar: [() => require('../../toolbar'), () => require('../../toolbar/view')],
  blocks: [() => require('../../blocks'), () => require('../../blocks/view')],
};

function find(name, side) {
  try {
    return load[name][side]().default || null;
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
}

/** The feature of that name, or null. */
export const optional = name => find(name, 0);

/** Its side for the read-only view, or null. */
export const optionalView = name => find(name, 1);
