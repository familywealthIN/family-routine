<template>
  <!--
    A labelled markdown field with an Edit / Preview toggle.

    Preview is the resting state — a goal item's CONTRIBUTION is read far more
    often than it is written, and the design renders it as prose with the field
    chrome out of the way. Clicking the preview enters edit mode, which is the
    design's "cursor:text" affordance made real.

    The editor itself is `@routine-notes/markdown-editor`, a block editor that
    shows the text as it will read, so going from Preview to Edit moves nothing
    but the field's outline. The mock hand-draws a toolbar strip; that is a mock
    standing in for a real editor, not a spec to re-implement — see
    docs/redesign/chassis.md § "Things the mocks get wrong on purpose".

    Pure presentational: `input` fires per keystroke for a live preview; `commit`
    is the save signal. It fires once typing pauses (autosave), when edit mode
    is left, and on `flush()` — and only when the text actually changed — so a
    container can save on `commit` without a mutation per character.

    The field owns the text being typed (`draft`). It used to commit `value`,
    the prop — which only moves if the parent writes every keystroke back, and
    no parent did, so every commit carried the old text and nothing ever saved.
  -->
  <div class="rn-mdf">
    <div class="rn-mdf__head">
      <div class="rn-mdf__label">{{ label }}</div>
      <div
        class="rn-mdf__toggle"
        :title="editing ? 'Show the rendered text' : 'Edit the markdown'"
        data-testid="markdown-toggle"
        @mousedown.prevent="toggle"
      >
        <i class="rn-mi rn-mdf__toggle-icon">{{ editing ? 'visibility' : 'edit' }}</i>
        {{ editing ? 'Preview' : 'Edit' }}
      </div>
    </div>

    <div v-if="editing" class="rn-mdf__editor" data-testid="markdown-editor">
      <markdown-editor
        :value="draft"
        variant="default"
        :editor-key="editorKey"
        :autofocus="caret"
        :label="label"
        @input="onInput"
      />
      <div class="rn-mdf__stats">
        <span>Type / for commands</span>
        <span data-testid="markdown-stats">{{ stats }}</span>
      </div>
    </div>

    <div
      v-else
      class="rn-mdf__preview"
      :class="{ 'rn-mdf__preview--empty': !hasValue }"
      title="Click to edit"
      data-testid="markdown-preview"
      @click="onPreviewClick"
    >
      <!--
        MarkdownView never passes HTML through: a contribution is user text, and
        letting it inject markup would make every goal item a stored-XSS vector.
        The one exception, an iframe from an allowed host, it draws itself (see
        utils/markdownEmbeds). Agent output is different — it is arbitrary
        webhook HTML and goes through the sandboxed iframe in AgentResultModal.
      -->
      <markdown-view
        v-if="hasValue"
        ref="view"
        :source="draft"
        interactive
        @input="onTick"
      />
      <span v-else>{{ placeholder }}</span>
    </div>
  </div>
</template>

<script>
import { MarkdownEditor, MarkdownView, loadMarkdownEditor } from '@routine-notes/markdown-editor';

/** How long typing must pause before the draft autosaves. */
export const AUTOSAVE_MS = 1000;

/** Markdown that is not a word of the text: embed code, code fences, addresses, ticks, callout names, numbers of a list. */
const NOT_WORDS = /<iframe[\s\S]*?<\/iframe>|^[\s>]*(?:`{3,}|~{3,}).*|\]\([^)]*\)|^[\s>]*(?:[-*+]|\d+[.)])\s+\[[ x]\]|\[![a-z]+\]|^[\s>]*\d+[.)]\s/gim;
/** A word has more to it than signs, as the dashes of a table do not. */
const WORD = /[^\s!-/:-@[-`{-~]/;

/** Parts of the rendered text that do something of their own when clicked. */
const CONTROLS = 'a, button, input, label, summary, iframe, [role="button"], [data-no-edit]';

export default {
  name: 'MoleculeMarkdownField',
  components: { MarkdownEditor, MarkdownView },
  props: {
    value: { type: String, default: '' },
    label: { type: String, default: 'CONTRIBUTION' },
    /** Shown in place of the preview when there is nothing written yet. */
    placeholder: { type: String, default: 'Click to add a contribution…' },
    /**
     * Bumped by the parent when the underlying entity changes, so the
     * editor starts over instead of keeping the previous item's undo history.
     */
    editorKey: { type: [String, Number], default: 0 },
  },
  data() {
    return {
      editing: false,
      /** The text as typed. The editor and the preview both read this. */
      draft: this.value || '',
      /** The last text known saved — the prop's, or our own last commit. */
      saved: this.value || '',
      autosaveTimer: null,
      /** Where the cursor starts: the point that was clicked, or the end. */
      caret: 'end',
    };
  },
  computed: {
    hasValue() {
      return !!(this.draft && this.draft.trim());
    },
    /** Only the lines with words on them: the editor does not show the empty ones between blocks. */
    stats() {
      const lines = (this.draft || '').replace(NOT_WORDS, ' ').split('\n')
        .map(line => line.split(/\s+/).filter(word => WORD.test(word)).length)
        .filter(words => words);
      return `${lines.length} lines · ${lines.reduce((sum, words) => sum + words, 0)} words`;
    },
  },
  watch: {
    /**
     * A save lands back here as a new prop. Mid-edit it must NOT reach the
     * draft: the editor takes on any outside value, which would jump the
     * cursor and drop whatever was typed while the save was in flight.
     */
    value(next) {
      this.saved = next || '';
      if (!this.editing) this.draft = this.saved;
    },
    /**
     * A different item means a different field; never open it mid-swap. A
     * pending autosave is dropped, not fired: by now the parent's item is the
     * NEW one, so committing would write this text onto the wrong item.
     */
    editorKey() {
      this.cancelAutosave();
      this.editing = false;
      this.draft = this.value || '';
      this.saved = this.draft;
    },
  },
  mounted() {
    // Have the editor ready by the time the text is clicked. A failure shows
    // when it is needed, not now.
    loadMarkdownEditor().catch(() => {});
  },
  beforeDestroy() {
    // Leaving the page within the autosave delay still saves.
    this.commit();
  },
  methods: {
    onInput(text) {
      this.draft = text;
      this.$emit('input', text);
      this.cancelAutosave();
      this.autosaveTimer = setTimeout(this.commit, AUTOSAVE_MS);
    },
    cancelAutosave() {
      if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    },
    /** Emit the draft once, if it differs from what is already saved. */
    commit() {
      this.cancelAutosave();
      if (this.draft === this.saved) return;
      this.saved = this.draft;
      this.$emit('commit', this.draft);
    },
    /** A to-do ticked in the preview is a whole edit: save it at once. */
    onTick(text) {
      this.onInput(text);
      this.commit();
    },
    toggle() {
      this.caret = 'end';
      this.setEditing(!this.editing);
    },
    onPreviewClick(event) {
      const { target } = event;
      if (event.defaultPrevented || (target.closest && target.closest(CONTROLS))) return;
      // Selecting some text to copy it ends in a click too.
      if (String(window.getSelection() || '').trim()) return;
      this.caret = this.pointInText(event);
      this.setEditing(true);
    },
    /** The clicked point, measured from the corner of the rendered text. */
    pointInText({ clientX, clientY }) {
      const { view } = this.$refs;
      if (!view) return 'end';
      const { left, top } = view.$el.getBoundingClientRect();
      return { x: clientX - left, y: clientY - top };
    },
    setEditing(next) {
      if (next === this.editing) return;
      this.editing = next;
      if (!next) this.commit();
      this.$emit('editing', next);
    },
    /** Called by the parent when the sheet closes, so an open edit still saves. */
    flush() {
      if (this.editing) this.setEditing(false);
      else this.commit();
    },
  },
};
</script>

<style>
.rn-mdf {
  font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
}

.rn-mdf__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
}

.rn-mdf__label {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .5px;
  color: rgba(0, 0, 0, .45);
}

.rn-mdf__toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  font-size: 12px;
  font-weight: 600;
  color: #288bd5;
  cursor: pointer;
}

/* A real button keeps its hover tint, but only where a pointer can actually
   hover — otherwise it latches on after a tap, same as the preview did. */
@media (hover: hover) and (pointer: fine) {
  .rn-mdf__toggle:hover {
    background: rgba(40, 139, 213, .08);
  }
}

.rn-mdf__toggle-icon {
  font-size: 16px;
}

/* The outline sits just outside the preview's own box, so the text is in the
   same place in both. With a mouse the editor also needs a little room for the
   grip of a block; what a wider gutter would take, the text would lose. */
.rn-mdf__editor {
  margin: 3px -11px 0;
  border-radius: 10px;
  border: 1px solid #288bd5;
  box-shadow: 0 0 0 3px rgba(40, 139, 213, .12);
  overflow: hidden;
}

@media (hover: hover) and (pointer: fine) {
  .rn-mdf__editor {
    --rn-md-gutter: 2px;
    margin-left: -13px;
  }
}

.rn-mdf__stats {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 12px;
  border-top: 1px solid rgba(0, 0, 0, .06);
  background: #fafafa;
  font-size: 11px;
  color: rgba(0, 0, 0, .45);
}

.rn-mdf__preview {
  margin: 4px -10px 0;
  padding: 6px 10px;
  border-radius: 8px;
  cursor: text;
  min-height: 40px;
  font-size: 15px;
  line-height: 1.6;
  overflow-wrap: break-word;
}

/* No hover wash on the preview. It is a block of text, not a control, and on
   a touch screen `:hover` sticks after the tap — so in a dialog the whole
   field kept a grey background once it had been touched. */

.rn-mdf__preview--empty {
  color: rgba(0, 0, 0, .35);
}
</style>
