<!--
  The menu under the cursor. The cursor stays in the text, so keys come from
  the editor (`onKeyDown`) and the text area says which row is current.
-->
<template>
  <floating-panel
    ref="panel"
    :open="!!menu"
    :anchor="anchor"
    :editor="editor"
    :placement="placement"
    :panel-class="`rn-md-slash rn-md-slash--${menu}`"
    role="presentation"
    testid="slash-menu"
    @close="close"
  >
    <menu-list
      :id="listId"
      ref="list"
      :items="items"
      :label="label"
      empty-text="No matches"
      @select="pick"
      @hook:mounted="onListMounted"
    />
  </floating-panel>
</template>

<script>
import { FloatingPanel, MenuList, followEditor } from '../../core/ui';
import { closeMenu, pickItem, shownMenu } from './SlashExtension';

let instances = 0;

export default {
  name: 'SlashMenu',
  components: { FloatingPanel, MenuList },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
  },

  data() {
    instances += 1;
    return { listId: `rn-md-slash-${instances}`, placement: 'bottom-start' };
  },

  computed: {
    shown() {
      return shownMenu(this.state);
    },
    menu() {
      return this.shown ? this.shown.menu : '';
    },
    label() {
      return this.menu ? this.editor.storage.slash.menus[this.menu].label : '';
    },
    items() {
      return this.shown ? this.shown.items : [];
    },
    from() {
      return this.shown ? this.shown.from : -1;
    },
    /** Where the command starts, not the cursor: typing must not move the menu. */
    anchor() {
      const { editor, from } = this;
      if (from < 0) return null;
      return {
        contextElement: editor.view.dom,
        getBoundingClientRect() {
          const { left, top, bottom } = editor.view.coordsAtPos(from);
          return {
            x: left, y: top, left, right: left, top, bottom, width: 0, height: bottom - top,
          };
        },
      };
    },
  },

  watch: {
    menu(menu) {
      if (!menu) this.reset();
    },
  },

  mounted() {
    this.editor.storage.slash.onKeyDown = event => this.onKeyDown(event);
  },

  beforeDestroy() {
    // An editor that went first has taken its storage with it.
    if (!this.editor.isDestroyed) this.editor.storage.slash.onKeyDown = () => false;
    this.reset();
  },

  methods: {
    onListMounted() {
      const { list } = this.$refs;
      this.describe({
        'aria-haspopup': 'listbox', 'aria-expanded': 'true', 'aria-controls': this.listId,
      });
      list.$watch('currentId', (id) => {
        this.describe({ 'aria-activedescendant': id });
      }, { immediate: true });
      this.$nextTick(this.keepSide);
    },

    /**
     * A menu that opened above the text stays there. Filtering shortens it
     * until it would fit below, and it would jump across the line being typed.
     */
    keepSide() {
      const { panel } = this.$refs;
      panel.reposition().then(() => {
        const { list } = this.$refs;
        if (!list || !this.anchor) return;
        const above = list.$el.getBoundingClientRect().top < this.anchor.getBoundingClientRect().top;
        this.placement = above ? 'top-start' : 'bottom-start';
      });
    },

    reset() {
      this.placement = 'bottom-start';
      this.describe({
        'aria-haspopup': '', 'aria-expanded': '', 'aria-controls': '', 'aria-activedescendant': '',
      });
    },

    /** Sets attributes on the text area; an empty one is removed. */
    describe(attributes) {
      if (this.editor.isDestroyed) return;
      const { dom } = this.editor.view;
      Object.keys(attributes).forEach((name) => {
        if (attributes[name]) dom.setAttribute(name, attributes[name]);
        else dom.removeAttribute(name);
      });
    },

    onKeyDown(event) {
      const { list } = this.$refs;
      const { key } = event;
      if (!list || event.metaKey || event.altKey) return false;
      if ((event.shiftKey || event.ctrlKey) && /^(Enter|Tab|Home|End)$/.test(key)) return false;
      if (this.items.length && (key === 'Home' || key === 'End')) {
        list.reset();
        if (key === 'End') list.move(-1);
        return true;
      }
      return list.handleKey(event);
    },

    pick(item) {
      pickItem(this.editor, item);
    },

    close(reason) {
      // An input method uses Escape too, to drop the word being composed.
      if (reason === 'escape' && this.editor.view.composing) return;
      closeMenu(this.editor);
    },
  },
};
</script>
