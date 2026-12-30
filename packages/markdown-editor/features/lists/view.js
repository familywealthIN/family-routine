import { BOX, boxLabel } from './checkbox';
import { lists } from './syntax';
import { mountTodos } from './ticking';
import './style.css';

const plainText = tokens => (tokens || [])
  .map(token => (/break$/.test(token.type) ? ' ' : token.content))
  .join('');

export default {
  name: 'lists',

  markdownIt: lists,

  markdownItView(md) {
    const { rules } = md.renderer;
    const { escapeHtml } = md.utils;
    // Without its bullets a list is no longer announced as one in Safari.
    rules.todo_list_open = () => '<ul class="rn-md-todos" role="list">\n';
    rules.todo_list_close = () => '</ul>\n';
    rules.list_item_open = (tokens, index, options, env, renderer) => {
      const todo = tokens[index].meta;
      if (!todo) return renderer.renderToken(tokens, index, options);
      const line = tokens[index + 2];
      const label = boxLabel(line.type === 'inline' ? plainText(line.children) : '');
      return `<li class="rn-md-todo"><input type="checkbox" class="${BOX}"`
        + ` data-line="${todo.line}" aria-label="${escapeHtml(label)}"`
        + `${todo.checked ? ' checked' : ''}${env && env.interactive ? '' : ' disabled'}>`
        + '<div class="rn-md-todo__body">';
    };
    rules.list_item_close = (tokens, index) => (tokens[index].meta ? '</div></li>\n' : '</li>\n');
  },

  mount: mountTodos,
};
