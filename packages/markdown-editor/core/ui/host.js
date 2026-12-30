/**
 * Where a popup's element goes. A Vuetify dialog traps focus and treats a
 * click outside its `.v-dialog__content` as a dismissal, so a popup opened
 * from inside one has to live inside it. Everywhere else it goes on the body:
 * sheets clip their overflow and are transformed, which breaks `fixed`.
 */
export function popupHost(element) {
  return (element && element.closest('.v-dialog__content')) || document.body;
}

/** True on phones and tablets, where there is no hover and no precise pointer. */
export function isTouchDevice() {
  return typeof window !== 'undefined'
    && !!window.matchMedia
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}
