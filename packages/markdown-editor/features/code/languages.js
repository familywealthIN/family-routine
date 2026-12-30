/**
 * The names a code block's language goes by. The grammars are in
 * `highlighter.js`, which loads later: this file is all that a page showing a
 * code block has to have.
 */
const language = (id, title, aliases = [], grammar = id) => ({
  id, title, aliases, grammar,
});

export const languages = [
  language('bash', 'Bash', ['sh', 'shell', 'zsh', 'console']),
  language('c', 'C', ['h']),
  language('cpp', 'C++', ['c++', 'cc', 'hpp']),
  language('css', 'CSS'),
  language('diff', 'Diff', ['patch']),
  language('go', 'Go', ['golang']),
  language('html', 'HTML', ['xhtml', 'vue', 'svg'], 'xml'),
  language('java', 'Java'),
  language('javascript', 'JavaScript', ['js', 'jsx', 'mjs', 'cjs', 'node']),
  language('json', 'JSON', ['jsonc', 'json5']),
  language('markdown', 'Markdown', ['md']),
  language('php', 'PHP'),
  language('python', 'Python', ['py']),
  language('sql', 'SQL', ['mysql', 'postgres', 'postgresql', 'sqlite']),
  language('typescript', 'TypeScript', ['ts', 'tsx']),
  language('xml', 'XML', ['rss', 'plist']),
  language('yaml', 'YAML', ['yml']),
];

const PLAIN = ['', 'text', 'txt', 'plain', 'plaintext'];
export const PLAIN_TITLE = 'Plain text';

const byName = new Map();
languages.forEach(each => [each.id, ...each.aliases].forEach(name => byName.set(name, each)));

/** A name as it reads: markdown lets punctuation in it be escaped. */
const spoken = name => String(name || '').replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** The language called `name`, or null when there is no grammar for it. */
export const findLanguage = name => byName.get(spoken(name).toLowerCase()) || null;

export const isPlain = name => PLAIN.includes(spoken(name).toLowerCase());

/** What to call it on screen. One we do not know keeps the name it was given. */
export function languageTitle(name) {
  if (isPlain(name)) return PLAIN_TITLE;
  const known = findLanguage(name);
  return known ? known.title : spoken(name);
}

/**
 * The text after a fence as `{ language, meta }`: `js{1,3} title="x"` is
 * JavaScript, and the rest is another tool's business, kept as it is.
 */
export function splitInfo(info) {
  const [, name, meta] = /^([^\s{:,]*)([^]*)$/.exec(String(info || '').trim());
  return { language: name, meta };
}

export function joinInfo({ language: name, meta }) {
  // Without a word in front of it, the rest would be read as the language.
  return (!name && /^\s/.test(meta) ? 'text' : name) + meta;
}
