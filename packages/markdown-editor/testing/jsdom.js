/** The layout APIs ProseMirror calls and jsdom lacks. Everything is at 0, 0. */
const rect = () => ({
  top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0,
});

if (typeof window !== 'undefined') {
  window.Range.prototype.getBoundingClientRect = rect;
  window.Range.prototype.getClientRects = () => [];
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
}
