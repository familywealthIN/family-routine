/**
 * A page with one editor on it, for the UI tests and for looking at by hand:
 *
 *   node harness/server.js            http://localhost:6123/
 *   PORT=7000 node harness/server.js
 *
 * Query: features=lists,slash  only these (default: all)
 *        value=…               opening markdown
 *        variant=compact
 *        host=page|sheet|dialog   what the editor sits in (see main.js)
 *        host=field            packages/ui MarkdownField in a sheet instead,
 *                              with the features the app has
 *        view=1                MarkdownView of the same text beside it
 *        app=1                 with the app's global styles, Vuetify's among them
 *        lazy=1                loaded as the app does; `harness.component.state`
 *                              is 'loading', 'ready' or 'failed'
 *
 * Bundles on request, so a reload always shows the current source.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const esbuild = require('esbuild');
const compiler = require('vue/compiler-sfc');

const PACKAGE = path.resolve(__dirname, '..');
const FIELD = path.resolve(PACKAGE, '../ui/molecules/MarkdownField');
const PORT = Number(process.env.PORT) || 6123;

const vueFiles = {
  name: 'vue-files',
  setup(build) {
    const parse = filename => compiler.parse({ source: fs.readFileSync(filename, 'utf8'), filename });
    build.onResolve({ filter: /\.vue\?css$/ }, ({ path: id }) => (
      { path: id.replace('?css', ''), namespace: 'vue-css' }
    ));
    // `scoped` is not handled: no component in here has it.
    build.onLoad({ filter: /.*/, namespace: 'vue-css' }, ({ path: filename }) => (
      { contents: parse(filename).styles.map(style => style.content).join('\n'), loader: 'css' }
    ));
    build.onLoad({ filter: /\.vue$/ }, ({ path: filename }) => {
      const { template, script, styles } = parse(filename);
      const { code, errors } = compiler.compileTemplate({
        source: template.content, filename, transformAssetUrls: false, prettify: false,
      });
      if (errors.length) return { errors: errors.map(text => ({ text: String(text) })) };
      return {
        contents: `${styles.length ? `import ${JSON.stringify(`${filename}?css`)};` : ''}
          ${script.content.replace('export default', 'const component =')}
          ${code}
          component.render = render;
          component.staticRenderFns = staticRenderFns;
          export default component;`,
        resolveDir: path.dirname(filename),
        loader: 'js',
      };
    });
  },
};

/** `virtual:features` is the chosen features; `virtual:view` their read side. */
const chosenFeatures = names => ({
  name: 'chosen-features',
  setup(build) {
    build.onResolve({ filter: /^virtual:/ }, ({ path: id }) => ({ path: id, namespace: 'virtual' }));
    build.onLoad({ filter: /.*/, namespace: 'virtual' }, ({ path: id }) => {
      const file = id === 'virtual:view' ? 'view.js' : 'index.js';
      const contents = names
        ? `${names.map((name, i) => `import f${i} from './features/${name}/${file}';`).join('\n')}
           export default [${names.map((name, i) => `f${i}`).join()}];`
        : `export { default } from './features/${file}';`;
      return { contents, resolveDir: PACKAGE, loader: 'js' };
    });
  },
});

function newestChange(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((newest, entry) => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return newest;
    const file = path.join(dir, entry.name);
    return Math.max(newest, entry.isDirectory() ? newestChange(file) : fs.statSync(file).mtimeMs);
  }, 0);
}

const bundles = new Map();

function bundle(features) {
  const stamp = Math.max(newestChange(PACKAGE), newestChange(FIELD));
  const cached = bundles.get(features);
  if (cached && cached.stamp === stamp) return cached.files;
  const files = esbuild.build({
    entryPoints: [path.join(__dirname, 'main.js')],
    outdir: '/out',
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2020',
    sourcemap: 'inline',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [vueFiles, chosenFeatures(features ? features.split(',') : null)],
  }).then(({ outputFiles }) => {
    const text = extension => (
      (outputFiles.find(file => file.path.endsWith(extension)) || { text: '' }).text
    );
    return { js: text('.js'), css: text('.css') };
  });
  bundles.set(features, { stamp, files });
  files.catch(() => bundles.delete(features));
  return files;
}

let appStyles = null;

/** Never cleared: these files belong to others and hardly change. */
function appCss() {
  appStyles = appStyles || esbuild.build({
    entryPoints: [path.join(__dirname, 'app.css')], bundle: true, write: false, logLevel: 'silent',
  }).then(({ outputFiles }) => outputFiles[0].text);
  return appStyles;
}

const page = (features, app) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,viewport-fit=cover">
<title>Markdown editor</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400..700;1,400..700&display=swap">
<link rel="stylesheet" href="https://fonts.googleapis.com/icon?family=Material+Icons">
${app ? '<link rel="stylesheet" href="/app.css">' : ''}
<link rel="stylesheet" href="/bundle.css?features=${features}">
</head>
<body>${app ? '<div class="application theme--light"><div class="application--wrap"><div id="app"></div></div></div>' : '<div id="app"></div>'}<script src="/bundle.js?features=${features}"></script></body>
</html>`;

http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const features = (url.searchParams.get('features') || '').replace(/[^\w,-]/g, '');
  const send = (status, type, body) => {
    response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
    response.end(body);
  };
  try {
    if (url.pathname === '/') send(200, 'text/html', page(features, url.searchParams.get('app')));
    else if (url.pathname === '/bundle.js') send(200, 'text/javascript', (await bundle(features)).js);
    else if (url.pathname === '/bundle.css') send(200, 'text/css', (await bundle(features)).css);
    else if (url.pathname === '/app.css') send(200, 'text/css', await appCss());
    else send(404, 'text/plain', 'Not found');
  } catch (error) {
    // Shown on the page as well, or a typo looks like an empty editor.
    console.error(error.message);
    if (url.pathname === '/bundle.css') send(200, 'text/css', '');
    else send(200, 'text/javascript', `document.body.innerHTML = '<pre></pre>'; document.body.firstChild.textContent = ${JSON.stringify(error.message)}; throw new Error(${JSON.stringify(error.message)});`);
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}/`));
