/**
 * highlight.js with our grammars. Heavy, so only ever loaded through
 * `loadHighlighter.js`: importing this file anywhere else puts all of it in
 * the main bundle.
 */
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { findLanguage } from './languages';

const grammars = {
  bash, c, cpp, css, diff, go, java, javascript, json, markdown, php, python, sql, typescript, xml, yaml,
};
Object.keys(grammars).forEach(name => hljs.registerLanguage(name, grammars[name]));

/** Longer code stays plain: colouring it on every key would be felt. */
const LONGEST = 20000;

const ENTITIES = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'",
};
const TOKEN = /<span class="([^"]*)">|<\/span>|(&(?:amp|lt|gt|quot|#x27);|[^<&]+)/g;

/**
 * highlight.js's HTML as flat runs `{ from, to, className }`. The editor needs
 * positions, and with runs neither side has to put HTML in the page.
 */
function toRuns(html) {
  const runs = [];
  const open = [];
  let at = 0;
  html.replace(TOKEN, (token, className, text) => {
    if (className !== undefined) open.push(className);
    else if (text === undefined) open.pop();
    else {
      const to = at + (ENTITIES[text] || text).length;
      const last = runs[runs.length - 1];
      // `language-css` only says where one language sits inside another.
      const current = open.filter(name => name.startsWith('hljs-')).pop();
      if (current && last && last.to === at && last.className === current) last.to = to;
      else if (current) runs.push({ from: at, to, className: current });
      at = to;
    }
    return '';
  });
  return runs;
}

/** The coloured runs of `text`; none when `name` is not a language we have. */
export function highlight(text, name) {
  const language = findLanguage(name);
  if (!language || text.length > LONGEST) return [];
  const { value } = hljs.highlight(text, { language: language.grammar, ignoreIllegals: true });
  return toRuns(value);
}
