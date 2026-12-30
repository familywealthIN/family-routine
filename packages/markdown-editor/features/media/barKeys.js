/**
 * Mixin for a bar beside the text, with its panel in `ref="bar"` and `shown`
 * for whether it is there. Alt-F10 moves the focus from the text into it;
 * arrows go along the buttons, Tab and Escape go back.
 */
export default {
  mounted() {
    document.addEventListener('keydown', this.onBarKeydown, true);
  },

  beforeDestroy() {
    document.removeEventListener('keydown', this.onBarKeydown, true);
  },

  methods: {
    barHasFocus() {
      return this.$refs.bar.$refs.panel.contains(document.activeElement);
    },

    onBarKeydown(event) {
      if (!this.shown || !this.moveInBar(event)) return;
      event.preventDefault();
      event.stopPropagation();
    },

    moveInBar({ key, altKey, target }) {
      const buttons = Array.from(this.$refs.bar.$refs.panel.querySelectorAll('button:not([disabled])'));
      if (this.editor.view.dom.contains(target)) {
        if (key !== 'F10' || !altKey) return false;
        buttons[0].focus();
        return true;
      }
      const at = buttons.indexOf(target);
      if (at < 0) return false;
      if (key === 'Tab') {
        this.editor.view.focus();
        return true;
      }
      const next = {
        ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1,
      }[key];
      if (next === undefined) return false;
      buttons[(next + buttons.length) % buttons.length].focus();
      return true;
    },
  },
};
