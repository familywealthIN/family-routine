<!--
  The languages a code block can be in, opened by the name in its corner. An
  editor event asks for it, `openCodeLanguage` with `{ anchor, getPos, onToggle }`.
-->
<template>
  <floating-panel
    ref="panel"
    :open="isOpen"
    :anchor="anchor"
    :editor="editor"
    placement="bottom-end"
    :distance="4"
    :max-height="320"
    label="Language"
    panel-class="rn-code-menu"
    testid="code-language"
    @close="onClose"
  >
    <div class="rn-code-menu__head">
      <input
        ref="field"
        v-model="query"
        class="rn-md-field"
        type="text"
        role="combobox"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-expanded="true"
        aria-label="Search languages"
        :aria-activedescendant="currentId"
        placeholder="Search languages"
        @keydown="onKeydown"
      >
    </div>
    <menu-list
      ref="list"
      :items="items"
      label="Languages"
      empty-text="No such language"
      @select="pick"
    />
  </floating-panel>
</template>

<script>
import { TextSelection } from '@tiptap/pm/state';
import { FloatingPanel, MenuList, followEditor } from '../../core/ui';
import {
  findLanguage, isPlain, languages, languageTitle, PLAIN_TITLE,
} from './languages';

const PLAIN = { id: '', title: PLAIN_TITLE, aliases: ['text'] };

export default {
  name: 'LanguageMenu',
  components: { FloatingPanel, MenuList },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    isOpen: false,
    anchor: null,
    /** The block's language when the menu opened. */
    language: '',
    query: '',
    currentId: '',
  }),

  computed: {
    items() {
      const known = findLanguage(this.language);
      const current = isPlain(this.language) ? PLAIN : known;
      const all = [PLAIN, ...languages];
      // One we have no grammar for is a language all the same.
      if (!current) all.unshift({ id: this.language, title: languageTitle(this.language), aliases: [] });
      const wanted = this.query.trim().toLowerCase();
      return all
        .filter(({ id, title, aliases }) => [id, title.toLowerCase(), ...aliases]
          .some(name => name.includes(wanted)))
        .map(({ id, title }) => ({
          id: id || 'plain',
          language: id,
          title,
          active: id === (current ? current.id : this.language),
        }));
    },
  },

  watch: {
    state() {
      if (this.isOpen && !this.block()) this.setOpen(false);
    },
  },

  created() {
    this.editor.on('openCodeLanguage', this.open);
  },

  beforeDestroy() {
    this.editor.off('openCodeLanguage', this.open);
  },

  methods: {
    /** The block the menu is for, or null once it is gone. */
    block() {
      const pos = this.getPos();
      const node = pos === undefined ? null : this.editor.state.doc.nodeAt(pos);
      return node && node.type.name === 'codeBlock' ? { node, pos } : null;
    },

    open({ anchor, getPos, onToggle }) {
      if (this.isOpen) {
        const isSame = this.anchor() === anchor;
        this.close();
        if (isSame) return;
      }
      this.getPos = getPos;
      this.onToggle = onToggle;
      this.anchor = () => anchor;
      this.language = this.block().node.attrs.language;
      this.query = '';
      this.setOpen(true);
      this.$nextTick(() => {
        const { panel, field, list } = this.$refs;
        // For the field to say, which has the focus while the list has the row.
        list.$watch('currentId', (id) => { this.currentId = id; }, { immediate: true });
        // Both need it in place: the list to scroll to its row, and the page
        // not to scroll to the field.
        panel.reposition().then(() => {
          if (!this.isOpen) return;
          list.current = Math.max(0, this.items.findIndex(item => item.active));
          // A phone's keyboard would cover the list.
          if (!this.context.isTouch) field.focus({ preventScroll: true });
        });
      });
    },

    setOpen(isOpen) {
      this.isOpen = isOpen;
      this.onToggle(isOpen);
    },

    close({ refocus = false } = {}) {
      this.setOpen(false);
      if (refocus && !this.context.isTouch) this.editor.view.focus();
    },

    onClose(reason) {
      this.close({ refocus: reason === 'escape' });
    },

    onKeydown(event) {
      this.$refs.list.handleKey(event);
    },

    pick({ language, active }) {
      const { view, state } = this.editor;
      const { pos, node } = this.block();
      const { tr } = state;
      const end = pos + 1 + node.content.size;
      if (!active) tr.setNodeAttribute(pos, 'language', language);
      // Whoever sets the language goes on to write in it.
      const { from, to } = tr.selection;
      if (from <= pos || to > end) tr.setSelection(TextSelection.create(tr.doc, end));
      view.dispatch(tr);
      this.close({ refocus: true });
    },
  },
};
</script>
