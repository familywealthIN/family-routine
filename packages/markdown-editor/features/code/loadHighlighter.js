/** Fetches the highlighter once, the first time there is something to colour. */

/** After a failure, offline say, how long before it is worth another try. */
const RETRY = 30000;

let highlight = null;
let loading = null;
let failedAt = -Infinity;

/** The `highlight` function once it is here, else null. */
export const loadedHighlighter = () => highlight;

/** Resolves to `highlight`, or to null: code reads well enough without it. */
export function loadHighlighter() {
  if (!loading && Date.now() - failedAt < RETRY) return Promise.resolve(null);
  if (!loading) {
    loading = import(/* webpackChunkName: "markdown-code" */ './highlighter').then(
      (module) => {
        highlight = module.highlight;
        return highlight;
      },
      () => {
        loading = null;
        failedAt = Date.now();
        return null;
      },
    );
  }
  return loading;
}
