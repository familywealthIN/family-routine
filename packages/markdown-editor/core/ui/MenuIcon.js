/** A Material icon by name, or a short text glyph such as "H1". */
export default {
  name: 'MenuIcon',
  functional: true,
  props: {
    icon: { type: String, default: '' },
    glyph: { type: String, default: '' },
  },
  render: (h, { props, data }) => h('span', {
    ...data,
    class: [props.icon ? 'rn-md-icon' : 'rn-md-glyph', data.class],
    attrs: { 'aria-hidden': 'true', ...data.attrs },
  }, props.icon || props.glyph),
};
