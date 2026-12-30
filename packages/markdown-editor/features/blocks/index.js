/**
 * Whole blocks: the handle beside them, dragging, their menu, and selecting
 * them from the keyboard. Answers `openBlockMenu`.
 */
import BlockHandle from './BlockHandle.vue';
import BlockMenu from './BlockMenu.vue';
import extensions from './extension';
import './style.css';

export default {
  name: 'blocks',
  extensions,
  ui: [BlockHandle, BlockMenu],
};
