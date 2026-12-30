/** Images and embeds for reading. */
import { watchImage } from './brokenImage';
import { readEmbeds, renderEmbeds } from './embedSyntax';
import { renderImages } from './imageSyntax';
import './style.css';

export default {
  name: 'media',

  markdownIt: readEmbeds,

  markdownItView(md) {
    renderImages(md);
    renderEmbeds(md);
  },

  mount(root) {
    const watches = Array.from(root.querySelectorAll('.rn-md-image'))
      .map(wrapper => watchImage(wrapper, wrapper.querySelector('img')));
    return () => watches.forEach(watch => watch.stop());
  },
};
