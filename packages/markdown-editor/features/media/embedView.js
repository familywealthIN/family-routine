/** An embed in the editor: the frame the view shows, under a cover. */
import { BOX_ATTRIBUTES, embedStyle, frameAttributes } from './embedSyntax';

function setAttributes(element, attributes) {
  Object.keys(attributes).forEach((name) => {
    if (element.getAttribute(name) !== attributes[name]) element.setAttribute(name, attributes[name]);
  });
}

export function createEmbedView({ node: first }) {
  let node = first;
  const dom = document.createElement('div');
  const frame = document.createElement('iframe');
  const cover = document.createElement('div');
  setAttributes(dom, BOX_ATTRIBUTES);
  // Keys and clicks inside a frame never reach the page, so nothing goes in.
  frame.tabIndex = -1;
  cover.className = 'rn-md-embed__cover';

  /** Only what changed: setting an address again starts the video over. */
  const show = () => {
    dom.style.cssText = embedStyle(node.attrs);
    setAttributes(frame, frameAttributes(node.attrs));
  };
  show();
  dom.appendChild(frame);
  dom.appendChild(cover);

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      show();
      return true;
    },
  };
}
