<!--
  The name and shortcut of the button under the pointer or the focus. Put it
  last in a panel whose buttons have `data-tip` and maybe `data-tip-keys`.
  Only for the eye: the buttons have accessible names of their own.
-->
<template>
  <span
    class="rn-md-tip"
    :class="{ 'rn-md-tip--shown': text }"
    :style="place"
    aria-hidden="true"
  >{{ text }}<span
    v-if="keys"
    class="rn-md-tip__keys"
  >{{ keys }}</span></span>
</template>

<script>
const DELAY = 350;
const EDGE = 8;
const GAP = 6;

export default {
  name: 'ButtonTips',

  props: {
    /** The rect of the text the panel belongs to; the tip keeps off it. */
    textRect: { type: Function, required: true },
  },

  data: () => ({ text: '', keys: '', place: {} }),

  mounted() {
    this.panel = this.$el.closest('.rn-md-panel');
    this.listeners = {
      pointerover: event => event.pointerType !== 'touch' && this.point(event.target),
      pointerleave: () => this.hide(),
      // Stays away until the pointer comes to another button.
      pointerdown: () => this.hide(this.button),
      focusin: event => this.point(event.target, 0),
      focusout: () => this.hide(),
    };
    Object.keys(this.listeners)
      .forEach(name => this.panel.addEventListener(name, this.listeners[name]));
  },

  beforeDestroy() {
    this.hide();
    Object.keys(this.listeners)
      .forEach(name => this.panel.removeEventListener(name, this.listeners[name]));
  },

  methods: {
    point(target, delay = this.text ? 0 : DELAY) {
      const button = target.closest('[data-tip]');
      if (button && button === this.button) return;
      if (!button) this.hide();
      else {
        clearTimeout(this.timer);
        this.button = button;
        this.timer = setTimeout(() => this.show(button), delay);
      }
    },

    hide(button = null) {
      clearTimeout(this.timer);
      this.button = button;
      this.text = '';
      this.keys = '';
    },

    show(button) {
      this.text = button.dataset.tip;
      this.keys = button.dataset.tipKeys || '';
      this.$nextTick(() => {
        if (this.button !== button) return;
        const panel = this.panel.getBoundingClientRect();
        const { left, width } = button.getBoundingClientRect();
        const { offsetWidth: own, offsetHeight } = this.$el;
        const x = Math.max(EDGE, Math.min(window.innerWidth - EDGE - own, left + (width - own) / 2));
        const below = panel.top < offsetHeight + GAP || panel.top >= this.textRect().bottom;
        this.place = {
          left: `${Math.round(x - panel.left)}px`,
          [below ? 'top' : 'bottom']: `calc(100% + ${GAP}px)`,
        };
      });
    },
  },
};
</script>
