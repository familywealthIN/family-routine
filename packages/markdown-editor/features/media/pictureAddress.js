/** Web addresses of pictures. Pure, apart from `loadsPicture`. */

const PICTURE_FILE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const BARE_HOST = /^[a-z\d-]+(\.[a-z\d-]+)+([/?#]|$)/i;

/**
 * `text` as an address a picture can have, or ''. Only the web: a picture in
 * `data:` form is thousands of characters, and a note is a small text field.
 */
export function toPictureAddress(text) {
  let address = String(text || '').trim();
  if (address.startsWith('//')) address = `https:${address}`;
  else if (BARE_HOST.test(address)) address = `https://${address}`;
  if (!/^https?:\/\/[^\s]+$/i.test(address)) return '';
  try {
    const url = new URL(address);
    return url.username || url.password ? '' : url.href;
  } catch (error) {
    return '';
  }
}

/** Whether `text` is nothing but the full address of a picture file. */
export function isPictureFile(text) {
  const address = /^https?:\/\//i.test(text) && toPictureAddress(text);
  return !!address && PICTURE_FILE.test(new URL(address).pathname);
}

/**
 * Whether a picture loads from `src`. An address that takes long gets the
 * benefit of the doubt.
 */
export function loadsPicture(src, patience = 6000) {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(true), patience);
    const settle = (loads) => {
      clearTimeout(timer);
      resolve(loads);
    };
    image.onload = () => settle(true);
    image.onerror = () => settle(false);
    image.src = src;
  });
}
