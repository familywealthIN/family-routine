<template>
  <!--
    A guided tour: the page dimmed, one real control lit, and a card beside it
    saying what it does. The steps are data (`constants/homeTour.js`), so another
    page can have a tour by passing its own.

    The lit area is a hole, not a copy: one transparent box whose huge shadow is
    the scrim, so what shows through is the live control. The overlay takes every
    tap and keeps the Tab key: a new user exploring the tour must not start a
    routine by poking the ring it is describing.

    Presentational: the page decides when it opens and hears `close` once, with
    whether the user reached the end.
  -->
  <div v-if="open && step" ref="root" class="rn-tour" data-testid="guided-tour">
    <div class="rn-tour__hole" :style="holeStyle" data-testid="guided-tour-hole">
      <i
        v-if="step.gesture === 'swipe' && rect"
        class="rn-mi rn-tour__hand"
        aria-hidden="true"
        data-testid="guided-tour-hand"
      >touch_app</i>
    </div>

    <section
      ref="card"
      class="rn-tour__card"
      :style="cardStyle"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      aria-labelledby="rn-tour-title"
      aria-describedby="rn-tour-body"
      data-testid="guided-tour-card"
    >
      <div aria-live="polite">
        <div v-if="!step.intro" class="rn-tour__count" data-testid="guided-tour-count">
          {{ stepNumber }} of {{ stepCount }}
        </div>
        <div id="rn-tour-title" class="rn-tour__title">{{ step.title }}</div>
        <div id="rn-tour-body" class="rn-tour__body">{{ step.body }}</div>
      </div>

      <div class="rn-tour__actions">
        <button
          v-if="!isLast"
          type="button"
          class="rn-tour__btn rn-tour__btn--quiet rn-tour__skip"
          data-testid="guided-tour-skip"
          @click="skip"
        >Skip</button>
        <button
          v-if="index > 0"
          type="button"
          class="rn-tour__btn rn-tour__btn--quiet"
          data-testid="guided-tour-back"
          @click="go(index - 1)"
        >Back</button>
        <button
          type="button"
          class="rn-tour__btn rn-tour__btn--primary"
          data-testid="guided-tour-next"
          @click="next"
        >{{ nextLabel }}</button>
      </div>
    </section>
  </div>
</template>

<script>
import { placeTourCard } from '../../utils/tourPlacement';

/** Breathing room between the lit control and the edge of the scrim. */
const HOLE_PAD = 6;
/**
 * How often the lit control is measured again. Home keeps settling after it
 * opens (goals land, the chat scrolls the card), and none of that is an event
 * the tour could listen for.
 */
const REMEASURE_MS = 200;

const EMPTY_BOX = {
  left: 0, top: 0, width: 0, height: 0,
};

const sameBox = (a, b) => a === b || (!!a && !!b
  && ['left', 'top', 'width', 'height'].every((side) => Math.abs(a[side] - b[side]) < 0.5));

export default {
  name: 'OrganismGuidedTour',
  props: {
    open: { type: Boolean, default: false },
    /**
     * [{ key, title, body, target?, round?, reveal?, gesture?, intro?, next? }]
     * `target` is a selector, or several whose boxes are joined; without one the
     * card is centred. `reveal` is scrolled into view first. `intro` steps are
     * left out of the "2 of 6" count. `next` overrides the button's label.
     */
    steps: { type: Array, default: () => [] },
  },
  data() {
    return {
      /** The steps whose control is on this screen, settled when the tour opens. */
      available: [],
      index: 0,
      rect: null,
      card: { width: 0, height: 0 },
      /** The whole screen, and the part of it clear of the notch and home bar. */
      screen: { ...EMPTY_BOX },
      safe: { ...EMPTY_BOX },
    };
  },
  computed: {
    step() {
      return this.available[this.index] || null;
    },
    isLast() {
      return this.index === this.available.length - 1;
    },
    counted() {
      return this.available.filter((step) => !step.intro);
    },
    stepNumber() {
      return this.counted.indexOf(this.step) + 1;
    },
    stepCount() {
      return this.counted.length;
    },
    nextLabel() {
      if (this.step.next) return this.step.next;
      return this.isLast ? 'Done' : 'Next';
    },
    /**
     * The lit box, kept on screen so an edge-to-edge control (the week strip, a
     * nav tab) still shows its rounded corners. With nothing to light it closes
     * to a point behind the card.
     */
    hole() {
      const { rect, screen } = this;
      if (!rect) {
        return {
          left: screen.left + screen.width / 2, top: screen.top + screen.height / 2, width: 0, height: 0,
        };
      }
      const left = Math.max(screen.left, rect.left - HOLE_PAD);
      const top = Math.max(screen.top, rect.top - HOLE_PAD);
      const right = Math.min(screen.left + screen.width, rect.left + rect.width + HOLE_PAD);
      const bottom = Math.min(screen.top + screen.height, rect.top + rect.height + HOLE_PAD);
      return {
        left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top),
      };
    },
    holeStyle() {
      const { hole } = this;
      return {
        left: `${hole.left}px`,
        top: `${hole.top}px`,
        width: `${hole.width}px`,
        height: `${hole.height}px`,
        borderRadius: this.step.round ? '50%' : '20px',
      };
    },
    cardStyle() {
      const place = placeTourCard(this.rect && this.hole, this.card, this.safe);
      return { left: `${place.left}px`, top: `${place.top}px` };
    },
  },
  watch: {
    open: {
      immediate: true,
      handler(isOpen) {
        if (isOpen) this.activate();
        else this.deactivate();
      },
    },
    // Rotating a tablet swaps the shell, and with it which controls exist.
    steps() {
      if (this.active) this.$nextTick(this.settleSteps);
    },
  },
  beforeDestroy() {
    this.deactivate();
  },
  methods: {
    activate() {
      if (this.active || typeof document === 'undefined') return;
      this.active = true;
      this.index = 0;
      this.returnFocus = document.activeElement;
      document.addEventListener('keydown', this.onKeydown);
      window.addEventListener('resize', this.measure);
      this.timer = setInterval(this.measure, REMEASURE_MS);
      // The controls being described may be rendering in this same tick.
      this.$nextTick(this.settleSteps);
    },
    deactivate() {
      if (!this.active) return;
      this.active = false;
      clearInterval(this.timer);
      document.removeEventListener('keydown', this.onKeydown);
      window.removeEventListener('resize', this.measure);
      this.available = [];
      this.rect = null;
      const back = this.returnFocus;
      this.returnFocus = null;
      if (back && typeof back.focus === 'function' && document.body.contains(back)) {
        back.focus();
      }
    },
    /** Keep the steps this screen can show, and stay on the current one if it can. */
    settleSteps() {
      if (!this.active) return;
      const current = this.step && this.step.key;
      this.available = this.steps.filter((step) => !step.target || this.boxOf(step.target));
      const kept = this.available.findIndex((step) => step.key === current);
      this.go(kept === -1 ? Math.min(this.index, this.available.length - 1) : kept);
    },
    go(index) {
      this.index = Math.max(0, index);
      this.reveal();
      this.$nextTick(() => {
        this.measure();
        // Into the dialog, not onto a button, as ResponsiveSheet does. Someone
        // tabbing through keeps their button from step to step.
        const { card } = this.$refs;
        if (card && !card.contains(document.activeElement)) card.focus();
      });
    },
    reveal() {
      const el = this.step && this.step.reveal && document.querySelector(this.step.reveal);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    },
    /** The box around every matching control that is actually drawn, or null. */
    boxOf(target) {
      const boxes = [].concat(target)
        .map((selector) => document.querySelector(selector))
        .filter(Boolean)
        .map((el) => el.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0);
      if (!boxes.length) return null;
      const left = Math.min(...boxes.map((box) => box.left));
      const top = Math.min(...boxes.map((box) => box.top));
      return {
        left,
        top,
        width: Math.max(...boxes.map((box) => box.right)) - left,
        height: Math.max(...boxes.map((box) => box.bottom)) - top,
      };
    },
    measure() {
      const { root, card } = this.$refs;
      if (!this.active || !this.step || !root || !card) return;
      const rect = this.step.target ? this.boxOf(this.step.target) : null;
      if (!sameBox(rect, this.rect)) this.rect = rect;
      if (card.offsetWidth !== this.card.width || card.offsetHeight !== this.card.height) {
        this.card = { width: card.offsetWidth, height: card.offsetHeight };
      }
      const box = root.getBoundingClientRect();
      const screen = {
        left: box.left, top: box.top, width: box.width, height: box.height,
      };
      if (!sameBox(screen, this.screen)) this.screen = screen;
      // The overlay's own padding is the notch and home-indicator insets.
      const css = window.getComputedStyle(root);
      const inset = (side) => parseFloat(css[`padding${side}`]) || 0;
      const safe = {
        left: box.left + inset('Left'),
        top: box.top + inset('Top'),
        width: box.width - inset('Left') - inset('Right'),
        height: box.height - inset('Top') - inset('Bottom'),
      };
      if (!sameBox(safe, this.safe)) this.safe = safe;
    },
    next() {
      if (this.isLast) this.finish(true);
      else this.go(this.index + 1);
    },
    skip() {
      this.finish(false);
    },
    finish(completed) {
      this.$emit('close', { completed, step: this.step.key });
    },
    /** Tab goes round the card's buttons: the page behind is out of reach. */
    keepFocus(event) {
      const { card } = this.$refs;
      const buttons = card ? Array.from(card.querySelectorAll('button')) : [];
      if (!buttons.length) return;
      const at = buttons.indexOf(document.activeElement);
      const last = buttons.length - 1;
      if (event.shiftKey ? at > 0 : at !== -1 && at < last) return;
      event.preventDefault();
      buttons[event.shiftKey ? last : 0].focus();
    },
    onKeydown(event) {
      if (event.key === 'Tab') this.keepFocus(event);
      if (event.key !== 'Escape' && event.key !== 'Esc') return;
      if (event.defaultPrevented || !this.step) return;
      this.skip();
    },
  },
};
</script>

<style>
/* Over every sheet (70), under the toast (75), which stays above all overlays. */
.rn-tour {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 72;
  box-sizing: border-box;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
    env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  overflow: hidden;
  touch-action: none;
  font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
  animation: rn-fade .2s ease;
}

.rn-tour__hole {
  position: absolute;
  box-sizing: border-box;
  box-shadow: 0 0 0 9999px rgba(15, 23, 42, .62);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: left .28s ease, top .28s ease, width .28s ease, height .28s ease;
}

.rn-tour__hand {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: rgba(40, 139, 213, .92);
  color: #fff;
  font-size: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 20px rgba(0, 0, 0, .28);
  animation: rn-tour-swipe 2.4s ease-in-out infinite;
}

.rn-tour__card {
  position: absolute;
  box-sizing: border-box;
  width: 340px;
  max-width: calc(100% - 32px);
  padding: 18px 18px 14px;
  background: #fff;
  color: rgba(0, 0, 0, .87);
  border-radius: 20px;
  box-shadow: 0 24px 48px -12px rgba(0, 0, 0, .35);
  transition: left .28s ease, top .28s ease;
}

/* Focused programmatically on open (tabindex -1); it is not a control. */
.rn-tour__card:focus {
  outline: none;
}

.rn-tour__count {
  font-size: 12px;
  font-weight: 700;
  color: #1f6fab;
  margin-bottom: 4px;
}

.rn-tour__title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
}

.rn-tour__body {
  font-size: 14px;
  line-height: 1.5;
  color: rgba(0, 0, 0, .62);
  margin-top: 6px;
}

.rn-tour__actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 14px;
}

.rn-tour__btn {
  height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 16px;
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  /* iOS answers two quick taps by selecting the label, and a selected label
     swallows every tap after that. */
  -webkit-user-select: none;
  user-select: none;
}

.rn-tour__btn--quiet {
  background: transparent;
  color: rgba(0, 0, 0, .62);
}

/* Skip holds the left edge, under the text; Back and Next stay together. */
.rn-tour__skip {
  margin-left: -14px;
}

.rn-tour__btn--primary {
  padding: 0 20px;
  background: #288bd5;
  color: #fff;
}

.rn-tour__skip + .rn-tour__btn,
.rn-tour__btn:first-child:not(.rn-tour__skip) {
  margin-left: auto;
}

@media (prefers-reduced-motion: reduce) {
  .rn-tour,
  .rn-tour__hand {
    animation: none;
  }

  .rn-tour__hole,
  .rn-tour__card {
    transition: none;
  }
}
</style>
