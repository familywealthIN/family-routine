<!--
  The card that asks for an address or an alt text, and the line that says why
  a picture was not added.
-->
<template>
  <span>
    <floating-panel
      ref="form"
      :open="!!card"
      :anchor="cardAnchor"
      :editor="editor"
      kind="card"
      panel-class="rn-md-media-card"
      :label="card ? card.title : ''"
      testid="media-card"
      @close="onFormClose"
    >
      <form
        v-if="card"
        novalidate
        @submit.prevent="apply"
        @keydown.tab="keepInside"
      >
        <label>
          <span class="rn-md-media-card__label">{{ card.field }}</span>
          <input
            ref="field"
            v-model="text"
            class="rn-md-field"
            type="text"
            :inputmode="card.inputmode"
            enterkeyhint="done"
            :autocapitalize="card.inputmode === 'url' ? 'off' : 'sentences'"
            autocomplete="off"
            :autocorrect="card.inputmode === 'url' ? 'off' : 'on'"
            :spellcheck="card.inputmode === 'url' ? 'false' : 'true'"
            :placeholder="card.placeholder"
            :readonly="checking"
            :aria-invalid="error ? 'true' : undefined"
            :aria-describedby="`${noteId}-error ${noteId}-hint`"
            @input="error = ''"
          >
        </label>
        <p
          v-if="error"
          :id="`${noteId}-error`"
          class="rn-md-media-card__error"
          role="alert"
        >{{ error }}</p>
        <p
          v-if="card.hint"
          :id="`${noteId}-hint`"
          class="rn-md-media-card__hint"
        >{{ card.hint }}</p>
        <div class="rn-md-media-card__actions">
          <template v-if="card.upload && canUpload">
            <input
              ref="files"
              type="file"
              accept="image/*"
              multiple
              hidden
              data-testid="media-files"
              @change="useFiles"
            >
            <button
              type="button"
              class="rn-md-button"
              @click="$refs.files.click()"
            >
              <menu-icon icon="file_upload" />
              Upload
            </button>
          </template>
          <button
            type="submit"
            class="rn-md-button rn-md-button--primary"
            :disabled="checking"
          >{{ checking ? 'Checking' : card.submit }}</button>
        </div>
      </form>
    </floating-panel>

    <floating-panel
      ref="notice"
      :open="!!notice"
      :anchor="lineAnchor"
      :editor="editor"
      kind="card"
      panel-class="rn-md-media-notice"
      role="alert"
      testid="media-notice"
      @close="notice = ''"
    >{{ notice }}</floating-panel>
  </span>
</template>

<script>
import { FloatingPanel, MenuIcon, followEditor } from '../../core/ui';
import { addMedia, changeSelected, selectedMedia } from './actions';
import { CARDS } from './cards';
import { loadsPicture } from './pictureAddress';
import { cursorAnchor, nodeAnchor } from './place';
import { addFiles, canUpload } from './uploads';

export default {
  name: 'MediaCards',
  components: { FloatingPanel, MenuIcon },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    /** The open card, one of `CARDS`. */
    card: null,
    text: '',
    error: '',
    checking: false,
    canUpload: false,
    notice: '',
  }),

  computed: {
    noteId() {
      return `rn-md-media-note-${this._uid}`; // eslint-disable-line no-underscore-dangle
    },
  },

  watch: {
    /** Keeps the outline of what the card changes. */
    card(card) {
      if (!this.editor.isDestroyed) this.editor.view.dom.classList.toggle('rn-md-with-media-card', !!card);
    },
    editorTick() {
      const { doc } = this.editor.state;
      // The places are out of date, and whoever types has moved on.
      if (doc !== this.doc) {
        this.close();
        this.notice = '';
      }
      this.doc = doc;
    },
  },

  created() {
    this.doc = this.editor.state.doc;
    this.events = {
      openImage: () => this.openCard('addImage'),
      openEmbed: () => this.openCard('addEmbed'),
      editMedia: ({ card }) => this.openCard(card),
      mediaNotice: ({ text }) => this.say(text),
    };
    Object.keys(this.events).forEach(name => this.editor.on(name, this.events[name]));
  },

  beforeDestroy() {
    Object.keys(this.events).forEach(name => this.editor.off(name, this.events[name]));
  },

  methods: {
    lineAnchor() {
      return cursorAnchor(this.editor.view);
    },
    cardAnchor() {
      const selected = this.card && this.card.changes && selectedMedia(this.editor.state);
      return selected ? nodeAnchor(this.editor.view, selected.pos) : this.lineAnchor();
    },

    openCard(name) {
      const card = CARDS[name];
      const selected = selectedMedia(this.editor.state);
      if (!this.editor.isEditable || (card.changes && !selected)) return;
      this.card = card;
      this.text = card.changes ? selected.node.attrs[card.changes] : '';
      this.firstText = this.text;
      this.error = '';
      this.checking = false;
      this.doubted = '';
      this.notice = '';
      this.canUpload = canUpload(this.context);
      this.focusField();
    },

    focusField() {
      // A panel cannot hold the focus until it has a place.
      this.$nextTick(() => this.$refs.form.reposition().then(() => {
        const { field } = this.$refs;
        if (!field) return;
        field.focus();
        field.select();
      }));
    },

    apply() {
      if (this.checking) return;
      const { card } = this;
      const text = this.text.trim();
      if (card.changes && text === this.firstText) {
        this.close({ refocus: true });
        return;
      }
      const { attributes, error, picture } = card.read(text);
      if (error) {
        this.fail(error);
      } else if (!picture || picture === this.doubted) {
        this.finish(attributes);
      } else {
        this.checking = true;
        loadsPicture(picture).then((loads) => {
          // Closed, or opened for something else, in the meantime.
          if (this.card !== card || !this.checking) return;
          this.checking = false;
          if (loads) {
            this.finish(attributes);
            return;
          }
          this.doubted = picture;
          this.fail('No picture was found there. Press Enter again to use the address anyway.');
        });
      }
    },
    fail(error) {
      this.error = error;
      this.$nextTick(() => this.$refs.form.reposition());
      this.$refs.field.focus();
    },
    finish(attributes) {
      const { node, changes } = this.card;
      this.close({ refocus: true });
      if (changes) changeSelected(this.editor, attributes);
      else addMedia(this.editor, node, attributes);
    },

    useFiles({ target }) {
      const files = Array.from(target.files);
      if (!files.length) return;
      this.close({ refocus: true });
      addFiles(this.editor, this.context, files, this.editor.state.selection.to);
    },

    onFormClose(reason) {
      this.close({ refocus: reason === 'escape' });
    },
    close({ refocus = false } = {}) {
      if (!this.card) return;
      this.card = null;
      this.checking = false;
      if (refocus) this.editor.view.focus();
    },

    say(text) {
      this.notice = text;
    },

    /**
     * Tab goes round in the form; behind it is the end of the page. Always
     * by hand, as Safari's own Tab leaves out the buttons.
     */
    keepInside(event) {
      const stops = Array.from(event.currentTarget.querySelectorAll('input:not([hidden]), button:not([disabled])'));
      const next = stops.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      event.preventDefault();
      stops[(next + stops.length) % stops.length].focus();
    },
  },
};
</script>
