import { Node } from '@tiptap/core';
import { BOX } from './checkbox';
import { todoView } from './todoView';

const list = (name, options) => Node.create({ name, group: 'block list', ...options });

export const BulletList = list('bulletList', {
  content: 'listItem+',
  parseHTML: () => [{ tag: 'ul' }],
  renderHTML: () => ['ul', 0],
});

export const OrderedList = list('orderedList', {
  content: 'listItem+',
  addAttributes: () => ({
    start: { default: 1, parseHTML: element => Number(element.getAttribute('start') || 1) || 0 },
  }),
  parseHTML: () => [{ tag: 'ol' }],
  renderHTML: ({ node }) => ['ol', node.attrs.start === 1 ? {} : { start: node.attrs.start }, 0],
});

export const ListItem = Node.create({
  name: 'listItem',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'li' }],
  renderHTML: () => ['li', 0],
});

export const TaskList = list('taskList', {
  content: 'taskItem+',
  parseHTML: () => [{ tag: 'ul[data-type="taskList"], ul.rn-md-todos', priority: 60 }],
  renderHTML: () => ['ul', { 'data-type': 'taskList', class: 'rn-md-todos', role: 'list' }, 0],
});

export const TaskItem = Node.create({
  name: 'taskItem',
  content: 'paragraph block*',
  defining: true,

  addAttributes: () => ({
    checked: {
      default: false,
      parseHTML: element => element.getAttribute('data-checked') === 'true'
        || !!element.querySelector(`:scope > .${BOX}[checked]`),
    },
  }),

  parseHTML: () => [{ tag: 'li[data-type="taskItem"], li.rn-md-todo', priority: 60 }],

  /** What is copied. On screen it is `todoView`. */
  renderHTML: ({ node: { attrs: { checked } } }) => [
    'li',
    { 'data-type': 'taskItem', 'data-checked': String(checked), class: 'rn-md-todo' },
    ['input', { type: 'checkbox', class: BOX, ...(checked ? { checked: '' } : {}) }],
    ['div', { class: 'rn-md-todo__body' }, 0],
  ],

  addNodeView: () => todoView,
});
