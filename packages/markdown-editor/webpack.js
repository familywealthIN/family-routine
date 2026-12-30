/**
 * What webpack 4 needs to bundle this package. Node only: imported by the
 * hosts' build configs (apps/web-app/vue.config.js, apps/storybook), never by
 * the package itself.
 *
 * webpack 4 ignores `exports` maps, and three of our dependencies need help:
 *   - `@tiptap/pm/<name>` exists only in its exports map;
 *   - `markdown-it` resolves to `.mjs` sources written in syntax webpack 4
 *     cannot parse. Its standalone browser build is the same library;
 *   - `markdown-it-emoji`'s list is an `.mjs` that a CommonJS-minded webpack 4
 *     treats as strict ESM, which cannot see named exports of other files.
 */
const fs = require('fs');
const path = require('path');

function packageDir(name) {
  // `require.resolve('<name>/package.json')` is itself blocked by an exports
  // map, so walk node_modules the way webpack would.
  let dir = __dirname;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`markdown-editor: cannot find ${name}. Run yarn install.`);
    dir = parent;
  }
}

function markdownEditorAliases() {
  const aliases = {
    'markdown-it$': path.join(packageDir('markdown-it'), 'dist/markdown-it.js'),
  };
  const pm = path.join(packageDir('@tiptap/pm'), 'dist');
  fs.readdirSync(pm, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .forEach((entry) => {
      aliases[`@tiptap/pm/${entry.name}$`] = path.join(pm, entry.name, 'index.js');
    });
  return aliases;
}

const markdownEditorRules = [
  { test: /\.mjs$/, include: /node_modules/, type: 'javascript/auto' },
];

module.exports = { markdownEditorAliases, markdownEditorRules };
