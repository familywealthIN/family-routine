/**
 * What ProseMirror and Tiptap call that iOS 15.0 to 15.3 does not have. The app
 * installs from iOS 15.0. Imported before both, by MarkdownEditor.vue.
 */
function add(owner, name, value) {
  if (owner[name]) return;
  Object.defineProperty(owner, name, { value, configurable: true, writable: true });
}

function at(index) {
  const from = Math.trunc(index) || 0;
  return this[from < 0 ? this.length + from : from];
}

add(Object, 'hasOwn', (object, key) => Object.prototype.hasOwnProperty.call(object, key));
add(Array.prototype, 'at', at);
add(String.prototype, 'at', at);
add(Array.prototype, 'findLast', function findLast(matches, self) {
  for (let i = this.length - 1; i >= 0; i -= 1) {
    if (matches.call(self, this[i], i, this)) return this[i];
  }
  return undefined;
});
