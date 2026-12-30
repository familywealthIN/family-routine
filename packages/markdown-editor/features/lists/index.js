import {
  ListCommands, ListKeys, ListTabGuard, toList,
} from './commands';
import { JoinLists } from './joinLists';
import * as markdown from './markdown';
import {
  BulletList, ListItem, OrderedList, TaskItem, TaskList,
} from './nodes';
import { isItem } from './structure';
import { lists } from './syntax';
import './style.css';

const block = (listName, options) => ({
  id: listName,
  group: 'Lists',
  turnInto: true,
  matches: (node, parent) => isItem(node) && !!parent && parent.type.name === listName,
  command: chain => chain.command(toList(listName)),
  ...options,
});

export default {
  name: 'lists',

  markdownIt: lists,

  ...markdown,

  placeholder({ editor, node, pos }) {
    const $pos = editor.state.doc.resolve(pos);
    if (node.type.name !== 'paragraph' || !isItem($pos.parent) || $pos.index() > 0) return '';
    return $pos.parent.type.name === 'taskItem' ? 'To-do' : 'List';
  },

  extensions: () => [
    BulletList, OrderedList, ListItem, TaskList, TaskItem,
    ListCommands, ListKeys, ListTabGuard, JoinLists,
  ],

  blocks: [
    block('bulletList', {
      title: 'Bulleted list',
      hint: 'A simple list',
      icon: 'format_list_bulleted',
      keywords: ['bullets', 'points', 'unordered', 'ul'],
      markdown: '-',
      shortcut: 'Mod-Alt-5',
      order: 20,
    }),
    block('orderedList', {
      title: 'Numbered list',
      hint: 'Steps in order',
      icon: 'format_list_numbered',
      keywords: ['numbers', 'steps', 'ordered', 'ol'],
      markdown: '1.',
      shortcut: 'Mod-Alt-6',
      order: 21,
    }),
    block('taskList', {
      id: 'todo',
      title: 'To-do list',
      hint: 'Things to tick off',
      icon: 'check_box',
      keywords: ['todo', 'task', 'checkbox', 'checklist'],
      markdown: '[]',
      shortcut: 'Mod-Alt-4',
      order: 22,
    }),
  ],
};
