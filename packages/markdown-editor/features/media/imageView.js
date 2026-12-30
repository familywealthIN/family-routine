/** An image in the editor: the picture as the view shows it, and a handle. */
import { watchImage } from './brokenImage';
import { imageAttributes } from './imageSyntax';

const NARROWEST = 40;

/** The width that text has where `element` is: that of its paragraph or cell. */
export function textWidth(element) {
  let block = element.parentElement;
  while (block.parentElement && window.getComputedStyle(block).display === 'inline') {
    block = block.parentElement;
  }
  const { paddingLeft, paddingRight } = window.getComputedStyle(block);
  return block.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0);
}

/**
 * Whether `image` is as wide as the text without being told to. Measured:
 * Safari's `naturalWidth` of a drawing is the width it has at the moment.
 */
export function fillsText(image) {
  const { width } = image.style;
  image.style.width = 'auto';
  const isFull = image.offsetWidth >= Math.floor(textWidth(image.parentElement));
  image.style.width = width;
  return isFull;
}

/** Lets the right edge be dragged. `resize(width)` once, when it is let go. */
function addHandle(wrapper, image, resize) {
  const handle = document.createElement('span');
  handle.className = 'rn-md-image__handle';
  handle.title = 'Drag to resize';
  let drag = null;

  const finish = () => {
    drag = null;
    image.style.width = '';
    wrapper.classList.remove('rn-md-image--resizing');
  };
  const listeners = {
    pointerdown(event) {
      if (event.button) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      drag = {
        from: event.clientX, start: image.offsetWidth, most: Math.floor(textWidth(wrapper)), width: 0,
      };
      wrapper.classList.add('rn-md-image--resizing');
    },
    pointermove(event) {
      if (!drag) return;
      const wanted = Math.round(drag.start + event.clientX - drag.from);
      drag.width = Math.max(Math.min(NARROWEST, drag.most), Math.min(drag.most, wanted));
      image.style.width = `${drag.width}px`;
    },
    pointerup() {
      if (!drag) return;
      const { width, most } = drag;
      finish();
      if (!width) return;
      // As wide as the text, for a picture that is anyway, is no width at all.
      resize(width === most && fillsText(image) ? null : width);
    },
    pointercancel: finish,
    // The press would start to drag the whole image.
    mousedown: event => event.preventDefault(),
    dragstart: event => event.preventDefault(),
  };
  Object.keys(listeners).forEach(name => handle.addEventListener(name, listeners[name]));
  wrapper.appendChild(handle);
  return handle;
}

export function createImageView({ node: first, editor, getPos }) {
  let node = first;
  const dom = document.createElement('span');
  dom.className = 'rn-md-image';
  const image = document.createElement('img');
  dom.appendChild(image);
  const watch = watchImage(dom, image);

  /** Only what changed: setting an address again loads it again. */
  const show = () => {
    const wanted = imageAttributes(node.attrs);
    ['src', 'alt', 'title', 'width'].forEach((name) => {
      if (wanted[name] === undefined) image.removeAttribute(name);
      else if (image.getAttribute(name) !== wanted[name]) image.setAttribute(name, wanted[name]);
    });
  };
  show();

  const handle = addHandle(dom, image, (width) => {
    const { state, view } = editor;
    if (width !== node.attrs.width) {
      view.dispatch(state.tr.setNodeAttribute(getPos(), 'width', width));
    }
  });

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      show();
      watch.refresh();
      return true;
    },
    // Presses on the handle are not presses on the image.
    stopEvent: event => event.target === handle,
    destroy: watch.stop,
  };
}
