<!--
  A popup anchored to something in the editor: a menu, a toolbar, a picker.
  Handles where it is mounted, positioning, and closing; the slot is the rest.

  The editor keeps its selection and focus: pressing on the panel does not move
  focus unless the target is a field. `close` is emitted with 'escape' or
  'outside'; the parent decides, by changing `open`.

  Clicks stop at the panel. Choosing often removes what was clicked, and a dialog
  that then asks whether the click was inside it would find it was not, and close.
-->
<template>
  <span hidden>
    <div
      v-show="open"
      ref="panel"
      class="rn-md-panel"
      :class="[`rn-md-panel--${kind}`, panelClass]"
      :role="role"
      :aria-label="label || undefined"
      :data-testid="testid || undefined"
      @mousedown="keepEditorFocus"
      @click.stop
    >
      <slot v-if="open" />
    </div>
  </span>
</template>

<script>
import {
  autoUpdate, computePosition, flip, hide, offset, shift, size,
} from '@floating-ui/dom';
import { popupHost } from './host';

const EDGE = 8;
const FIELD = 'input, textarea, select, [contenteditable="true"]';

/** Open panels, oldest first. Only the newest answers Escape and presses. */
const stack = [];

export default {
  name: 'FloatingPanel',

  props: {
    open: { type: Boolean, default: false },
    /**
     * What the panel points at: an element, or anything with
     * `getBoundingClientRect()` such as a range of the document. A function is
     * called on every reposition. No type: to Vue an element is not an Object.
     */
    anchor: { type: null, default: null },
    /** The editor, to find the right place in the page to mount. */
    editor: { type: Object, default: null },
    placement: { type: String, default: 'bottom-start' },
    distance: { type: Number, default: 6 },
    /** 'menu' and 'card' are padded surfaces; 'bar' is a row of buttons. */
    kind: { type: String, default: 'menu' },
    role: { type: String, default: 'dialog' },
    label: { type: String, default: '' },
    maxHeight: { type: Number, default: 340 },
    panelClass: { type: [String, Array, Object], default: undefined },
    testid: { type: String, default: '' },
  },

  watch: {
    open: { handler: 'toggle' },
    anchor() {
      if (this.open) this.track();
    },
  },

  mounted() {
    if (this.open) this.toggle(true);
  },

  beforeDestroy() {
    this.toggle(false);
    const { panel } = this.$refs;
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
  },

  methods: {
    toggle(open) {
      const at = stack.indexOf(this);
      if (at >= 0) stack.splice(at, 1);
      this.untrack();
      document.removeEventListener('keydown', this.onKeydown, true);
      document.removeEventListener('pointerdown', this.onPointerdown, true);
      if (!open) return;
      stack.push(this);
      const from = this.editor && !this.editor.isDestroyed ? this.editor.view.dom : null;
      const host = popupHost(from);
      if (this.$refs.panel.parentNode !== host) host.appendChild(this.$refs.panel);
      document.addEventListener('keydown', this.onKeydown, true);
      document.addEventListener('pointerdown', this.onPointerdown, true);
      this.track();
    },

    reference() {
      return typeof this.anchor === 'function' ? this.anchor() : this.anchor;
    },

    track() {
      this.untrack();
      const reference = this.reference();
      if (!reference) return;
      // A virtual reference needs an element to know what scrolls around it.
      const watched = reference instanceof Element || reference.contextElement
        ? reference
        : { contextElement: this.editor && this.editor.view.dom, ...reference, getBoundingClientRect: () => reference.getBoundingClientRect() };
      this.stopTracking = autoUpdate(watched, this.$refs.panel, () => this.reposition());
    },

    untrack() {
      if (this.stopTracking) this.stopTracking();
      this.stopTracking = null;
    },

    /** Room to leave at each side. A phone's clock and its bar over the keyboard are no room. */
    padding() {
      const { touchbar } = (this.editor && this.editor.storage) || {};
      const clock = parseFloat(getComputedStyle(this.$refs.panel).scrollMarginTop) || 0;
      return {
        top: EDGE + clock, right: EDGE, bottom: EDGE + (touchbar ? touchbar.height : 0), left: EDGE,
      };
    },

    /** Public: call after the panel's content changes size. */
    reposition() {
      const { panel } = this.$refs;
      const reference = this.reference();
      if (!panel || !reference || !this.open) return Promise.resolve();
      const padding = this.padding();
      const place = computePosition(reference, panel, {
        placement: this.placement,
        strategy: 'fixed',
        middleware: [
          offset(this.distance),
          flip({ padding }),
          shift({ padding }),
          size({
            padding,
            apply: ({ availableHeight, availableWidth }) => {
              panel.style.maxHeight = `${Math.max(120, Math.min(this.maxHeight, availableHeight))}px`;
              panel.style.maxWidth = `${availableWidth}px`;
            },
          }),
        ],
      });
      // Asked apart from the place, and not as `fixed`: once an iPhone has panned
      // the page for its keyboard, `fixed` counts from elsewhere than rectangles
      // do. floating-ui allows for that in the anchor and not in the scrollers
      // around it, so every line looked scrolled away and no menu ever showed.
      const sight = computePosition(reference, panel, { strategy: 'absolute', middleware: [hide()] });
      return Promise.all([place, sight]).then(([{ x, y }, { middlewareData }]) => {
        panel.style.left = `${Math.round(x)}px`;
        panel.style.top = `${Math.round(y)}px`;
        // Scrolled away inside its own scroller: hide, but stay open.
        panel.style.visibility = middlewareData.hide.referenceHidden ? 'hidden' : 'visible';
      });
    },

    onKeydown(event) {
      if (event.key !== 'Escape' || stack[stack.length - 1] !== this) return;
      // Ours alone: the sheet or dialog around the editor stays open.
      event.preventDefault();
      event.stopPropagation();
      this.$emit('close', 'escape');
    },

    onPointerdown(event) {
      const above = stack.slice(stack.indexOf(this));
      if (above.some(({ $refs }) => $refs.panel.contains(event.target))) return;
      const reference = this.reference();
      if (reference instanceof Element && reference.contains(event.target)) return;
      this.$emit('close', 'outside');
    },

    keepEditorFocus(event) {
      if (!event.target.closest(FIELD)) event.preventDefault();
    },
  },
};
</script>
