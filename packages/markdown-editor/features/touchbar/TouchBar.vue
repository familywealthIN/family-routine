<!--
  A row of buttons right above the on-screen keyboard while the text has the
  focus, or at the bottom of the window when the keyboard is a real one.

  Pressing it never moves the focus, which would take the keyboard away. That
  is `mousedown` alone: cancelling the touch as well would also cancel the
  click and scrolling the row.

  Clicks stop at the bar: many buttons are gone once they have done their work,
  and a host asking whether a click was inside it would be told no.

  The empty `touchstart` listener is for iOS, which shows `:active` only there.
-->
<template>
  <div
    ref="room"
    class="rn-md-touchroom"
  >
    <div
      v-show="shown"
      ref="bar"
      class="rn-md-touchbar"
      role="toolbar"
      aria-label="Formatting"
      data-no-swipe-dismiss
      data-testid="md-touchbar"
      @touchstart.passive="() => {}"
      @mousedown.prevent
      @click.stop
      @contextmenu.prevent
    >
      <template v-if="shown">
        <div
          v-if="choosing"
          ref="choices"
          class="rn-md-touchbar__row rn-md-touchbar__row--choices"
          role="group"
          aria-label="Turn into"
        >
          <button
            v-for="choice in choices"
            :key="choice.id"
            type="button"
            tabindex="-1"
            class="rn-md-button rn-md-touchbar__choice"
            :data-item="choice.id"
            :aria-pressed="String(choice.pressed)"
            @click="choose(choice)"
          >
            <menu-icon
              :icon="choice.icon"
              :glyph="choice.glyph"
            />
            {{ choice.title }}
          </button>
        </div>
        <div class="rn-md-touchbar__main">
          <div
            ref="row"
            class="rn-md-touchbar__row"
          >
            <div
              v-for="group in groups"
              :key="group[0].id"
              class="rn-md-touchbar__group"
            >
              <button
                v-for="button in group"
                :key="button.id"
                type="button"
                tabindex="-1"
                class="rn-md-button rn-md-touchbar__button"
                :data-item="button.id"
                :aria-label="button.title"
                :aria-pressed="button.pressed === undefined ? null : String(button.pressed)"
                :aria-expanded="button.expanded === undefined ? null : String(button.expanded)"
                :aria-disabled="button.disabled ? 'true' : null"
                @click="press(button)"
              >
                <menu-icon
                  :icon="button.icon"
                  :glyph="button.glyph"
                />
                <menu-icon
                  v-if="button.expanded !== undefined"
                  class="rn-md-touchbar__caret"
                  :icon="button.expanded ? 'arrow_drop_down' : 'arrow_drop_up'"
                />
              </button>
            </div>
          </div>
          <button
            type="button"
            tabindex="-1"
            class="rn-md-button rn-md-touchbar__button rn-md-touchbar__close"
            data-item="close"
            aria-label="Hide keyboard"
            @click="editor.commands.blur()"
          >
            <menu-icon icon="keyboard_hide" />
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<script>
import { followEditor, MenuIcon, popupHost } from '../../core/ui';
import { blockChoices, buttonGroups, hasSelectedText } from './buttons';
import { cursorRect, isWithin, scrollBetween } from './reveal';
import { readViewport, watchViewport } from './viewport';

/**
 * How long the keyboard has to come up after the text gets the focus. Until
 * then the bar waits, or it would flash at the bottom of the window first.
 */
const KEYBOARD_DELAY = 400;

/**
 * How long the space under the text stays after the text loses the focus. A
 * press on the host's own button is what often takes it, and the button must
 * not move away between the press and the click.
 */
const LEAVE_DELAY = 300;

const HEIGHT = '--rn-md-touchbar-height';

/** The bar on screen: a page may have many editors, each with a bar. */
let current = null;

export default {
  name: 'TouchBar',
  components: { MenuIcon },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    shown: false,
    /** The second row, with the kinds to turn the block into, is open. */
    choosing: false,
  }),

  computed: {
    groups() {
      return this.state && this.shown
        ? buttonGroups(this.editor, this.context.blocks, {
          choosing: this.choosing,
          toggleChoosing: () => { this.choosing = !this.choosing; },
        })
        : [];
    },
    choices() {
      return this.state ? blockChoices(this.editor, this.context.blocks) : [];
    },
    hasSelection() {
      return !!this.state && hasSelectedText(this.state);
    },
  },

  watch: {
    choosing(open) {
      document[open ? 'addEventListener' : 'removeEventListener']('keydown', this.onKeydown, true);
      this.$nextTick(() => {
        this.settle();
        const row = this.$refs.choices;
        const chosen = row && row.querySelector('[aria-pressed="true"]');
        if (chosen) row.scrollLeft = chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2;
      });
    },
    // Formatting moves to the front then, so that is what should show.
    hasSelection() {
      this.$nextTick(() => {
        if (this.$refs.row) this.$refs.row.scrollLeft = 0;
      });
    },
  },

  mounted() {
    this.viewport = readViewport();
    this.unwatchViewport = watchViewport(this.onViewport);
    this.editor.on('transaction', this.onTransaction);
    this.$watch('hasFocus', this.onFocusChange, { immediate: true });
  },

  beforeDestroy() {
    this.hide();
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.unwatchViewport();
    this.editor.off('transaction', this.onTransaction);
    const { bar } = this.$refs;
    if (bar.parentNode) bar.parentNode.removeChild(bar);
  },

  methods: {
    onFocusChange(hasFocus) {
      clearTimeout(this.timer);
      if (hasFocus) {
        if (this.viewport.keyboard) this.show();
        else this.timer = setTimeout(this.show, KEYBOARD_DELAY);
      } else {
        this.hide();
        this.timer = setTimeout(this.takeRoomBack, LEAVE_DELAY);
      }
    },

    show() {
      if (this.shown || !this.hasFocus || this.editor.isDestroyed) return;
      clearTimeout(this.timer);
      const { bar } = this.$refs;
      const host = popupHost(this.editor.view.dom);
      if (bar.parentNode !== host) host.appendChild(bar);
      this.shown = true;
      current = this;
      document.addEventListener('touchend', this.onTouchend, { capture: true, passive: false });
      this.editor.storage.touchbar.reveal = () => this.reveal();
      this.$nextTick(this.settle);
    },

    hide() {
      document.removeEventListener('touchend', this.onTouchend, true);
      this.shown = false;
      this.choosing = false;
      if (!this.editor.isDestroyed) this.editor.storage.touchbar.reveal = null;
      this.publish(0);
    },

    /** Tells popups and hosts how much space the bar takes. */
    publish(height) {
      this.height = height;
      // An editor that went first has taken its storage with it.
      if (!this.editor.isDestroyed) this.editor.storage.touchbar.height = height;
      if (current !== this) return;
      const { style } = document.documentElement;
      if (height) style.setProperty(HEIGHT, `${height}px`);
      else style.removeProperty(HEIGHT);
      if (!height) current = null;
    },

    /** After the bar, or the space for it, changed size. */
    settle() {
      if (!this.shown) return;
      this.place();
      this.publish(this.$refs.bar.offsetHeight);
      this.reveal({ afresh: true });
    },

    /** The bar's bottom edge on the bottom of what is visible. */
    place() {
      const {
        left, bottom, width, hidden,
      } = this.viewport;
      const { style } = this.$refs.bar;
      style.width = `${width}px`;
      style.transform = `translate(${left}px, ${bottom}px) translateY(-100%)`;
      style.setProperty('--rn-md-hidden', `${hidden}px`);
    },

    /**
     * The visible part above the bar, as `getBoundingClientRect` counts: an
     * iPhone from the top of what is visible, others from the top of the
     * window. The bar is on the bottom edge of it, so its own rectangle tells.
     */
    clearPart() {
      const { top, bottom } = this.$refs.bar.getBoundingClientRect();
      return { top: bottom - this.viewport.height, bottom: top };
    },

    onViewport(now, before) {
      // The bar is still where it was before.
      const couldSee = this.shown && isWithin(cursorRect(this.editor.view), this.clearPart());
      this.viewport = now;
      const turned = now.windowWidth !== before.windowWidth;
      if (before.keyboard && !now.keyboard && !turned) {
        // Put away while the text keeps the focus, as Android's back button
        // does. The bar goes with it, off the host's own buttons.
        this.hide();
        this.takeRoomBack();
      } else if (now.keyboard && this.hasFocus && !this.shown) {
        this.show();
      } else if (this.shown) {
        this.place();
        if (now.height === before.height && !turned) return;
        // Someone who scrolled away to read is not brought back because the
        // browser's address bar went away.
        const follow = couldSee || turned || (now.keyboard && !before.keyboard);
        cancelAnimationFrame(this.frame);
        // A host that makes room for the keyboard itself goes first.
        this.frame = requestAnimationFrame(() => {
          if (!this.shown) return;
          if (follow) this.settle();
          else this.publish(this.$refs.bar.offsetHeight);
        });
      }
    },

    onTransaction({ transaction }) {
      if (transaction.getMeta('rnSetValue')) return;
      if (transaction.docChanged) this.choosing = false;
      if (!transaction.docChanged && !transaction.selectionSet) return;
      // Typing goes on with no keyboard on screen: it is a real one.
      if (!this.shown && transaction.docChanged) this.show();
      if (transaction.selection.empty && !transaction.scrolledIntoView) this.reveal();
    },

    /** Scrolls the cursor to between the top of the screen and the bar. */
    reveal({ afresh = false } = {}) {
      if (!this.shown) return;
      const { view } = this.editor;
      const { room } = this.$refs;
      const scroll = () => scrollBetween(view.dom, cursorRect(view), this.clearPart());
      if (afresh) room.style.height = '';
      let below = scroll();
      // The host has no more to scroll: a sheet that fits its text, or the
      // last line of a page. Space under the text gives it more, or pushes a
      // sheet up. In a centred dialog half of it is lost, hence the loop.
      for (let i = 0; below >= 1 && i < 10; i += 1) {
        const { offsetHeight } = room;
        room.style.height = `${offsetHeight + Math.ceil(below)}px`;
        const left = scroll();
        if (left >= below) {
          room.style.height = `${offsetHeight}px`;
          return;
        }
        below = left;
      }
    },

    /** Not while a field in one of the editor's popups has the keyboard. */
    takeRoomBack() {
      const { activeElement } = document;
      const inPopup = this.viewport.keyboard && !!activeElement && !!activeElement.closest('.rn-md-panel');
      if (!this.shown && !inPopup && this.$refs.room) this.$refs.room.style.height = '';
    },

    press(button) {
      if (!button.disabled) button.run();
    },

    /**
     * Chrome moves a tap between two buttons to the nearest one. When that one
     * is scrolled out of the window, the tap ends up outside the page and takes
     * the focus from the text. Nothing of the page is hit then, but the finger
     * is on the bar.
     */
    onTouchend(event) {
      if (event.target !== document.documentElement) return;
      const { clientX, clientY } = event.changedTouches[0];
      const {
        left, right, top, bottom,
      } = this.$refs.bar.getBoundingClientRect();
      const isOnBar = clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
      if (isOnBar) event.preventDefault();
    },

    choose(choice) {
      this.choosing = false;
      choice.run();
    },

    /** Escape on a real keyboard closes the second row, not the host. */
    onKeydown(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.choosing = false;
    },
  },
};
</script>
