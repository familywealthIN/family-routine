<!-- "Embed", beside a link that was just pasted. -->
<template>
  <floating-panel
    ref="bar"
    :open="shown"
    :anchor="anchor"
    :editor="editor"
    kind="bar"
    label="Pasted link"
    testid="embed-offer"
    @close="onClose"
  >
    <button
      v-if="shown"
      type="button"
      class="rn-md-button rn-md-embed-offer"
      @click="accept"
    >
      <menu-icon icon="smart_display" />
      Embed
    </button>
  </floating-panel>
</template>

<script>
import { FloatingPanel, MenuIcon, followEditor } from '../../core/ui';
import barKeys from './barKeys';
import { acceptOffer, dismissOffer, embedOffer } from './embedOffer';
import { cursorAnchor } from './place';

export default {
  name: 'EmbedOffer',
  components: { FloatingPanel, MenuIcon },
  mixins: [followEditor, barKeys],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  computed: {
    shown() {
      return !!embedOffer(this.state);
    },
  },

  methods: {
    anchor() {
      return cursorAnchor(this.editor.view);
    },
    accept() {
      acceptOffer(this.editor);
    },
    onClose() {
      const wasInside = this.barHasFocus();
      dismissOffer(this.editor);
      if (wasInside) this.editor.view.focus();
    },
  },
};
</script>
