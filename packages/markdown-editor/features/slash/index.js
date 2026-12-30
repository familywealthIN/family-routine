/**
 * Menus asked for by typing a character: `/` for blocks, `:` for emoji and
 * `@` for dates. Also answers `openBlocks` and `openEmoji`.
 */
import { createSlashExtension } from './SlashExtension';
import SlashMenu from './SlashMenu.vue';
import './style.css';

export default {
  name: 'slash',
  extensions: context => [createSlashExtension(context)],
  ui: [SlashMenu],
};
