/** The quiet box in place of a picture that cannot be loaded. */

function element(className, text) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

function brokenBox(image) {
  const alt = image.getAttribute('alt');
  const address = image.getAttribute('src');
  const box = element('rn-md-image__broken', '');
  const icon = element('rn-md-icon', 'image_not_supported');
  icon.setAttribute('aria-hidden', 'true');
  const text = element('rn-md-image__text', '');
  text.appendChild(element('rn-md-image__alt', alt || 'This picture did not load'));
  if (address) text.appendChild(element('rn-md-image__address', address));
  box.appendChild(icon);
  box.appendChild(text);
  box.title = address || '';
  return box;
}

/**
 * Shows the box in `wrapper` while its `image` has nothing to show, and tries
 * again once the connection is back. Call it before the image can have
 * failed: in the same task that made it. Returns `refresh()`, for when its
 * alt text or address changed, and `stop()`.
 */
export function watchImage(wrapper, image) {
  let box = null;
  const toggle = (isBroken) => {
    if (box) box.remove();
    box = isBroken ? wrapper.appendChild(brokenBox(image)) : null;
    wrapper.classList.toggle('rn-md-image--broken', isBroken);
  };
  const onError = () => toggle(true);
  const onLoad = () => toggle(false);
  const retry = () => {
    if (box) image.setAttribute('src', image.getAttribute('src'));
  };
  image.addEventListener('error', onError);
  image.addEventListener('load', onLoad);
  window.addEventListener('online', retry);
  return {
    refresh() {
      if (box) toggle(true);
    },
    stop() {
      image.removeEventListener('error', onError);
      image.removeEventListener('load', onLoad);
      window.removeEventListener('online', retry);
    },
  };
}
