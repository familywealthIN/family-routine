<!--
  Two cards for links. The form adds or edits one: Mod-k, or the `openLink`
  event. The other shows where a link goes, while the pointer or the cursor is
  on it, or after a tap.
-->
<template>
  <span>
    <floating-panel
      ref="form"
      :open="!!target"
      :anchor="targetAnchor"
      :editor="editor"
      kind="card"
      panel-class="rn-md-link-form"
      :label="target && target.link ? 'Edit link' : 'Add link'"
      testid="link-form"
      @close="onFormClose"
    >
      <form
        v-if="target"
        novalidate
        @submit.prevent="apply"
        @keydown.tab="moveInside"
      >
        <label class="rn-md-link-form__field">
          <span class="rn-md-link-form__label">Link</span>
          <input
            ref="address"
            v-model="address"
            class="rn-md-field"
            type="text"
            inputmode="url"
            enterkeyhint="done"
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            placeholder="Paste or type an address"
            :aria-invalid="error ? 'true' : undefined"
            :aria-describedby="error ? errorId : undefined"
            @input="error = ''"
          >
        </label>
        <p
          v-if="error"
          :id="errorId"
          class="rn-md-link-form__error"
          role="alert"
        >{{ error }}</p>
        <label
          v-if="target.asksText"
          class="rn-md-link-form__field"
        >
          <span class="rn-md-link-form__label">Text</span>
          <input
            v-model="text"
            class="rn-md-field"
            type="text"
            enterkeyhint="done"
            autocomplete="off"
            placeholder="Same as the link"
          >
        </label>
        <div class="rn-md-link-form__actions">
          <button
            v-if="target.link"
            type="button"
            class="rn-md-button"
            @click="removeTarget"
          >Remove link</button>
          <button
            type="submit"
            class="rn-md-button rn-md-button--primary"
          >{{ target.link ? 'Save' : 'Add link' }}</button>
        </div>
      </form>
    </floating-panel>

    <floating-panel
      ref="card"
      :open="!!shown"
      :anchor="cardAnchor"
      :editor="editor"
      kind="bar"
      panel-class="rn-md-link-card"
      label="About this link"
      testid="link-card"
      @close="onCardClose"
    >
      <template v-if="shown">
        <button
          type="button"
          class="rn-md-button rn-md-link-card__address"
          :title="shown.href"
          :aria-label="`Open ${shownAddress} in a new tab`"
          @click="open"
        >
          <span class="rn-md-link-card__text">{{ shownAddress }}</span>
          <menu-icon icon="open_in_new" />
        </button>
        <span class="rn-md-divider" />
        <button
          type="button"
          class="rn-md-button"
          :aria-label="copied ? 'Copied' : 'Copy link'"
          data-tip="Copy link"
          @click="copy"
        >
          <menu-icon :icon="copied ? 'check' : 'content_copy'" />
        </button>
        <button
          type="button"
          class="rn-md-button"
          aria-label="Edit link"
          data-tip="Edit link"
          @click="editShown"
        >
          <menu-icon icon="edit" />
        </button>
        <button
          type="button"
          class="rn-md-button"
          aria-label="Remove link"
          data-tip="Remove link"
          @click="removeShown"
        >
          <menu-icon icon="link_off" />
        </button>
        <button-tips :text-rect="() => cardAnchor().getBoundingClientRect()" />
      </template>
    </floating-panel>
  </span>
</template>

<script>
import { FloatingPanel, MenuIcon, followEditor } from '../../core/ui';
import ButtonTips from './ButtonTips.vue';
import { copyText } from './copyText';
import { showLinkTarget } from './FormattingExtension';
import {
  applyLink, isAddress, linkAroundCursor, linkFromDom, linkTarget, openLink, readable, removeLink, toHref,
} from './links';
import { rangeAnchor } from './place';

/** Passing over a link, with the pointer or the cursor, is not asking about it. */
const SHOW_AFTER = 300;
/** Time to get from the link to the card. */
const HIDE_AFTER = 250;

const same = (one, other) => !!one && !!other && one.from === other.from && one.href === other.href;

function onlyText(doc, { from, to }) {
  let only = true;
  doc.nodesBetween(from, to, (node) => {
    if (node.isLeaf && !node.isText) only = false;
  });
  return only;
}

export default {
  name: 'LinkCards',
  components: { ButtonTips, FloatingPanel, MenuIcon },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    /** What the form is about: `linkTarget()` and `asksText`; null when closed. */
    target: null,
    address: '',
    text: '',
    error: '',
    /** Links to show the card for: under the pointer, and around the cursor. */
    hovered: null,
    entered: null,
    copied: false,
  }),

  computed: {
    shown() {
      return this.target ? null : this.hovered || this.entered;
    },
    shownAddress() {
      return this.shown ? readable(this.editor.markdown.md, this.shown.href) : '';
    },
    errorId() {
      return `rn-md-link-error-${this._uid}`; // eslint-disable-line no-underscore-dangle
    },
  },

  watch: {
    editorTick: 'follow',
    shown(link, before) {
      if (!same(link, before)) this.copied = false;
    },
  },

  mounted() {
    this.doc = this.editor.state.doc;
    this.selection = this.editor.state.selection;
    this.editor.on('openLink', this.openForm);
    const { dom } = this.editor.view;
    const card = this.$refs.card.$refs.panel;
    this.listeners = [
      [dom, 'pointerover', this.onPointerover],
      [dom, 'pointerleave', this.leave],
      [dom, 'click', this.onClick],
      [card, 'pointerenter', () => clearTimeout(this.hoverTimer)],
      [card, 'pointerleave', this.leave],
    ];
    this.listeners.forEach(([target, name, run]) => target.addEventListener(name, run));
  },

  beforeDestroy() {
    [this.hoverTimer, this.enterTimer, this.copiedTimer].forEach(clearTimeout);
    this.editor.off('openLink', this.openForm);
    this.listeners.forEach(([target, name, run]) => target.removeEventListener(name, run));
  },

  methods: {
    /** Runs after every change in the editor, and when it gets or loses focus. */
    follow() {
      const { doc, selection } = this.editor.state;
      const edited = doc !== this.doc;
      const focused = this.editor.view.hasFocus();
      const moved = !selection.eq(this.selection) || (focused && !this.focused);
      this.doc = doc;
      this.selection = selection;
      this.focused = focused;
      if (edited) {
        // The places are out of date, and whoever types is not asking.
        this.closeForm();
        this.hideCard();
      } else if (!selection.empty || !focused) {
        this.hideCard();
      } else if (moved) {
        this.enter();
      }
    },

    /** The cursor moved: shows the link it came to rest in. */
    enter() {
      clearTimeout(this.enterTimer);
      const { from } = this.selection;
      // A phone puts the cursor at the end of the word, not where the tap was.
      const { tapped } = this;
      if (!tapped || from < tapped.from || from > tapped.to) this.tapped = null;
      const link = linkAroundCursor(this.editor.state) || this.tapped;
      if (!same(link, this.dismissed)) this.dismissed = null;
      if (!link || this.dismissed) this.entered = null;
      else if (!same(link, this.entered)) {
        this.entered = null;
        this.enterTimer = setTimeout(() => { this.entered = link; }, SHOW_AFTER);
      }
    },

    hideCard() {
      [this.hoverTimer, this.enterTimer].forEach(clearTimeout);
      this.hovered = null;
      this.entered = null;
      this.tapped = null;
    },

    onPointerover(event) {
      if (event.pointerType === 'touch' || event.buttons) return;
      const link = this.editor.state.selection.empty && linkFromDom(this.editor.view, event.target);
      if (!link) this.leave();
      else {
        clearTimeout(this.hoverTimer);
        if (!same(link, this.hovered)) {
          this.hoverTimer = setTimeout(() => { this.hovered = link; }, SHOW_AFTER);
        }
      }
    },
    leave() {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = setTimeout(() => { this.hovered = null; }, HIDE_AFTER);
    },

    onClick(event) {
      if (!this.context.isTouch || !this.editor.state.selection.empty) return;
      const link = linkFromDom(this.editor.view, event.target);
      if (!link) return;
      clearTimeout(this.enterTimer);
      this.dismissed = null;
      this.tapped = link;
      this.entered = link;
    },

    onCardClose(reason) {
      // Presses elsewhere move the cursor or the focus, and `follow` sees that.
      if (reason !== 'escape') return;
      this.dismissed = this.entered;
      this.hideCard();
    },

    cardAnchor() {
      return this.shown ? rangeAnchor(this.editor.view, this.shown, this.$refs.card) : null;
    },
    open() {
      openLink(this.editor.markdown.md, this.shown.href);
    },
    copy() {
      const { href } = this.shown;
      // For pasting into a message, not into a browser.
      copyText(/^mailto:/i.test(href) ? this.shownAddress : href).then((done) => {
        this.copied = done;
        clearTimeout(this.copiedTimer);
        this.copiedTimer = setTimeout(() => { this.copied = false; }, 1500);
      });
    },
    editShown() {
      const { from, to, ...link } = this.shown;
      this.returnsFocus = this.editor.view.hasFocus();
      this.edit({ from, to, link: { from, to, ...link } });
    },
    removeShown() {
      removeLink(this.editor, this.shown);
    },

    openForm() {
      const target = this.editor.isEditable && linkTarget(this.editor.state);
      if (!target) return;
      this.returnsFocus = true;
      this.edit(target);
    },

    edit(target) {
      const { md } = this.editor.markdown;
      const { from, to, link } = target;
      const { doc } = this.editor.state;
      const words = doc.textBetween(from, to);
      this.hideCard();
      this.target = { ...target, asksText: from === to || (!!link && onlyText(doc, target)) };
      this.text = words;
      this.address = link ? readable(md, link.href) : '';
      if (!link && isAddress(md, words)) this.address = words;
      this.firstAddress = this.address;
      this.error = '';
      showLinkTarget(this.editor, { from, to });
      // A panel cannot hold the focus until it has a place.
      this.$nextTick(() => this.$refs.form.reposition().then(() => {
        const { address } = this.$refs;
        if (!address) return;
        address.focus();
        address.select();
      }));
    },

    targetAnchor() {
      return this.target ? rangeAnchor(this.editor.view, this.target, this.$refs.form) : null;
    },

    apply() {
      const { md } = this.editor.markdown;
      const { target } = this;
      const address = this.address.trim();
      if (!address && target.link) {
        this.removeTarget();
        return;
      }
      // An address left alone keeps every character it had.
      const href = target.link && address === this.firstAddress
        ? target.link.href : toHref(md, address);
      if (!href) {
        this.error = address ? 'This does not look like a link.' : 'Type an address first.';
        this.$nextTick(() => this.$refs.form.reposition());
        this.$refs.address.focus();
        return;
      }
      this.closeForm({ refocus: true });
      applyLink(this.editor, target, {
        href,
        text: target.asksText ? this.text.trim() || address : '',
      });
    },
    removeTarget() {
      const { target } = this;
      this.closeForm({ refocus: true });
      removeLink(this.editor, target.link);
    },

    onFormClose(reason) {
      this.closeForm({ refocus: reason === 'escape' && this.returnsFocus });
    },
    closeForm({ refocus = false } = {}) {
      if (!this.target) return;
      this.target = null;
      showLinkTarget(this.editor, null);
      if (refocus) this.editor.view.focus();
    },

    /**
     * Tab goes round in the form; behind it is the end of the page. Left to
     * itself, Safari would also pass over the buttons.
     */
    moveInside(event) {
      const stops = Array.from(event.currentTarget.querySelectorAll('input, button'));
      const next = stops.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      event.preventDefault();
      stops[(next + stops.length) % stops.length].focus();
    },
  },
};
</script>
