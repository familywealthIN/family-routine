/** Where the page may not use the clipboard, such as plain http. */
function copyOldWay(text) {
  const active = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;opacity:0';
  // Beside the focus, so that a dialog that keeps it inside lets it go there.
  (active && active !== document.body ? active.parentNode : document.body).appendChild(field);
  field.select();
  let done = false;
  try {
    done = document.execCommand('copy');
  } catch (error) {
    done = false;
  }
  field.remove();
  if (active && active.focus) active.focus();
  return done;
}

/** Puts `text` on the clipboard; resolves to whether it worked. */
export function copyText(text) {
  const { clipboard } = navigator;
  if (!clipboard || !clipboard.writeText) return Promise.resolve(copyOldWay(text));
  return clipboard.writeText(text).then(() => true, () => copyOldWay(text));
}
