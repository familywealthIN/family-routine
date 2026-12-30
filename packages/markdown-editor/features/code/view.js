/** Code blocks for reading: coloured once the highlighter is there. */
import { addCopyButton } from './copy';
import { findLanguage, languageTitle, splitInfo } from './languages';
import { loadedHighlighter, loadHighlighter } from './loadHighlighter';
import './style.css';

const codeOf = block => block.querySelector('code');

/** Without the newline before the closing fence, which is not in the code. */
const textOf = block => codeOf(block).textContent.replace(/\n$/, '');

function renderCode({ escapeHtml }, { content, info }) {
  const { language } = splitInfo(info);
  const name = escapeHtml(language);
  return `<div class="rn-code" data-language="${name}">`
    + `<div class="rn-code__bar"><span class="rn-code__language">${escapeHtml(languageTitle(language))}</span></div>`
    // An empty block keeps the height of the line it has in the editor.
    + `<pre><code${name ? ` class="language-${name}"` : ''}>${escapeHtml(content || '\n')}</code></pre></div>\n`;
}

/** Wraps the runs of `code` in spans. Only ever text nodes, never HTML. */
function colour(block, highlight) {
  const code = codeOf(block);
  const text = code.textContent;
  const runs = highlight(text, block.getAttribute('data-language'));
  if (!runs.length) return;
  const coloured = document.createDocumentFragment();
  let at = 0;
  const addText = (to) => {
    if (to > at) coloured.appendChild(document.createTextNode(text.slice(at, to)));
  };
  runs.forEach(({ from, to, className }) => {
    addText(from);
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text.slice(from, to);
    coloured.appendChild(span);
    at = to;
  });
  addText(text.length);
  code.textContent = '';
  code.appendChild(coloured);
}

export default {
  name: 'code',

  markdownItView(md) {
    const render = (tokens, index) => renderCode(md.utils, tokens[index]);
    md.renderer.rules.fence = render;
    md.renderer.rules.code_block = render;
  },

  mount(root) {
    const blocks = Array.from(root.querySelectorAll('.rn-code'));
    const cleanups = blocks.map(block => addCopyButton(block.querySelector('.rn-code__bar'), {
      getCode: () => codeOf(block),
      getText: () => textOf(block),
    }));

    const known = blocks.filter(block => findLanguage(block.getAttribute('data-language')));
    const colourAll = highlight => known.forEach(block => colour(block, highlight));
    let isShown = true;
    if (known.length && loadedHighlighter()) {
      colourAll(loadedHighlighter());
    } else if (known.length) {
      loadHighlighter().then((highlight) => {
        if (highlight && isShown) colourAll(highlight);
      });
    }

    return () => {
      isShown = false;
      cleanups.forEach(cleanup => cleanup());
    };
  },
};
