<!--
  The bar over selected text. The selection and the focus stay in the text
  while it is used with a pointer; Alt-F10 moves the focus into it.
-->
<template>
  <span v-if="!context.isTouch">
    <floating-panel
      ref="bar"
      :open="shown"
      :anchor="anchor"
      :editor="editor"
      placement="top-start"
      :distance="8"
      kind="bar"
      panel-class="rn-md-format"
      role="toolbar"
      label="Text formatting"
      testid="format-bar"
      @close="onBarClose"
    >
      <template v-if="shown">
        <button
          v-if="kinds.length"
          ref="turn"
          type="button"
          class="rn-md-button rn-md-format__turn"
          :class="{ 'rn-md-button--active': menu === 'turn' }"
          :tabindex="tabindex('turn')"
          :aria-label="`Turn into, now ${kindTitle}`"
          aria-haspopup="listbox"
          :aria-expanded="menu === 'turn' ? 'true' : 'false'"
          data-tip="Turn into"
          data-button="turn"
          @click="toggleMenu('turn')"
        >
          <span class="rn-md-format__kind">{{ kindTitle }}</span>
          <menu-icon icon="expand_more" />
        </button>
        <span
          v-if="kinds.length"
          class="rn-md-divider"
        />
        <button
          v-for="mark in shownMarks"
          :key="mark.id"
          type="button"
          class="rn-md-button"
          :tabindex="tabindex(mark.id)"
          :aria-label="mark.title"
          :aria-pressed="mark.active ? 'true' : 'false'"
          :disabled="mark.disabled"
          :data-tip="mark.title"
          :data-tip-keys="mark.shortcut"
          :data-button="mark.id"
          @click="toggleMark(mark.id)"
        >
          <menu-icon :icon="mark.icon" />
        </button>
        <span class="rn-md-divider" />
        <button
          v-for="action in actions"
          :key="action.id"
          type="button"
          class="rn-md-button"
          :class="{ 'rn-md-button--active': action.active }"
          :tabindex="tabindex(action.id)"
          :aria-label="action.title"
          :disabled="action.disabled"
          :data-tip="action.title"
          :data-tip-keys="action.shortcut"
          :data-button="action.id"
          @click="action.run"
        >
          <menu-icon :icon="action.icon" />
        </button>
        <button
          ref="more"
          type="button"
          class="rn-md-button"
          :class="{ 'rn-md-button--active': menu === 'more' || moreMarks.some(item => item.active) }"
          :tabindex="tabindex('more')"
          aria-label="More formatting"
          aria-haspopup="listbox"
          :aria-expanded="menu === 'more' ? 'true' : 'false'"
          data-tip="More"
          data-button="more"
          @click="toggleMenu('more')"
        >
          <menu-icon icon="more_horiz" />
        </button>
        <button-tips :text-rect="textRect" />
      </template>
    </floating-panel>

    <floating-panel
      ref="menuPanel"
      :open="shown && !!menu"
      :anchor="menuAnchor"
      :editor="editor"
      :distance="8"
      panel-class="rn-md-format-menu"
      role="presentation"
      testid="format-menu"
      @close="menu = ''"
    >
      <menu-list
        ref="list"
        :items="menuItems"
        :label="menu === 'turn' ? 'Turn into' : 'More formatting'"
        @select="choose"
      />
    </floating-panel>
  </span>
</template>

<script>
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { blockAt, canHoldBlocks, turnInto } from '../../core/blocks';
import { marks } from '../../core/marks';
import {
  FloatingPanel, MenuIcon, MenuList, followEditor, formatShortcut,
} from '../../core/ui';
import ButtonTips from './ButtonTips.vue';
import { clearFormatting, hasFormatting } from './FormattingExtension';
import { linkTarget } from './links';
import { endsOf, rangeAnchor } from './place';

const MORE = ['superscript', 'subscript'];
/** Long enough that Shift with an arrow key held down does not flash the bar. */
const AFTER_KEYS = 250;
const AFTER_POINTER = 80;

/** The first textblock of the selection that is not code, or null. */
function firstText({ doc, selection }) {
  if (!(selection instanceof TextSelection || selection instanceof AllSelection)) return null;
  const { from, to } = selection;
  let found = null;
  doc.nodesBetween(from, to, (node, pos) => {
    if (found || !node.isTextblock || node.type.spec.code) return !found;
    const [start, end] = [Math.max(from - pos - 1, 0), Math.min(to - pos - 1, node.content.size)];
    if (start < end && node.textBetween(start, end).trim()) found = doc.resolve(pos + 1);
    return false;
  });
  return found;
}

export default {
  name: 'FormatBar',
  components: {
    ButtonTips, FloatingPanel, MenuIcon, MenuList,
  },
  mixins: [followEditor],

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    shown: false,
    /** 'turn', 'more' or '': the menu that is open. */
    menu: '',
    /** The button Tab lands on; arrows move it. */
    current: '',
  }),

  computed: {
    $text() {
      return firstText(this.state);
    },
    kinds() {
      const { $from, $to } = this.state.selection;
      return this.$text && canHoldBlocks(this.$text) && canHoldBlocks($from) && canHoldBlocks($to)
        ? this.context.blocks.filter(block => block.turnInto)
        : [];
    },
    kind() {
      return this.$text ? blockAt(this.$text, this.context.blocks) : null;
    },
    kindTitle() {
      return this.kind ? this.kind.title : 'Text';
    },
    markButtons() {
      return this.state && marks.map(mark => ({
        id: mark.id,
        title: mark.title,
        icon: mark.icon,
        shortcut: formatShortcut(mark.shortcut),
        active: mark.isActive(this.editor),
        disabled: !mark.canToggle(this.editor),
      }));
    },
    shownMarks() {
      return this.markButtons.filter(({ id }) => !MORE.includes(id));
    },
    moreMarks() {
      return this.markButtons.filter(({ id }) => MORE.includes(id));
    },
    actions() {
      return [{
        id: 'link',
        title: 'Link',
        icon: 'link',
        shortcut: formatShortcut('Mod-k'),
        active: this.state && this.editor.isActive('link'),
        disabled: !linkTarget(this.state),
        run: this.link,
      }, {
        id: 'clear',
        title: 'Clear formatting',
        icon: 'format_clear',
        shortcut: formatShortcut('Mod-\\'),
        disabled: !hasFormatting(this.state),
        run: () => clearFormatting(this.editor),
      }];
    },
    menuItems() {
      if (this.menu === 'more') return this.moreMarks;
      return this.menu ? this.kinds.map(block => ({
        id: block.id,
        title: block.title,
        icon: block.icon,
        glyph: block.glyph,
        shortcut: formatShortcut(block.shortcut),
        active: !!this.kind && this.kind.id === block.id,
      })) : [];
    },
  },

  watch: {
    editorTick: 'follow',
  },

  mounted() {
    if (this.context.isTouch) return;
    this.delay = AFTER_KEYS;
    /** 'press' while a button is down in the text, 'drag' while something is dragged. */
    this.busy = '';
    this.listeners = [
      [document, 'pointerdown', this.onPointerdown],
      [document, 'pointerup', this.onRelease],
      [document, 'pointercancel', this.onRelease],
      // A context menu may keep the release of the button to itself.
      [document, 'contextmenu', this.onRelease],
      [document, 'dragstart', this.onDragstart],
      [document, 'dragend', this.onRelease],
      // Text that was moved away takes its `dragend` with it.
      [document, 'drop', this.onRelease],
      [document, 'focusout', this.checkFocus],
      [document, 'keydown', this.onKeydown],
    ];
    this.listeners.forEach(([target, name, run]) => target.addEventListener(name, run, true));
    this.editor.on('openLink', this.hide);
  },

  beforeDestroy() {
    this.hide();
    (this.listeners || [])
      .forEach(([target, name, run]) => target.removeEventListener(name, run, true));
    this.editor.off('openLink', this.hide);
  },

  methods: {
    anchor() {
      return rangeAnchor(this.editor.view, endsOf(this.editor.state.selection), this.$refs.bar);
    },
    textRect() {
      return this.anchor().getBoundingClientRect();
    },
    menuAnchor() {
      return this.$refs[this.menu] || null;
    },

    /** Whether the bar has something to work on, wherever the focus is. */
    applies() {
      return this.editor.isEditable && !this.busy && !!firstText(this.editor.state);
    },
    /** Asks the page, not the editor: another window in front is no reason to hide. */
    textHasFocus() {
      return this.editor.view.hasFocus();
    },
    barHasFocus() {
      return this.$refs.bar.$refs.panel.contains(document.activeElement);
    },
    checkFocus() {
      if (!this.shown) return;
      // It may be on its way from the text into the bar, or back.
      setTimeout(() => {
        if (this.editor.isDestroyed || this.textHasFocus() || this.barHasFocus()) return;
        this.hide();
      });
    },

    /** Runs after every change in the editor, and when it gets the focus. */
    follow() {
      if (this.context.isTouch) return;
      const { selection } = this.editor.state;
      const moved = !this.last || !this.last.eq(selection);
      this.last = selection;
      if (moved) this.dismissed = false;
      if (!this.applies()) {
        this.hide();
      } else if (this.shown) {
        if (moved) this.menu = '';
        this.$nextTick(() => this.$refs.bar && this.$refs.bar.reposition());
      } else if (this.textHasFocus() && !this.dismissed && (moved || !this.waiting)) {
        this.show(this.delay);
      }
    },

    show(delay) {
      clearTimeout(this.timer);
      this.waiting = true;
      this.timer = setTimeout(() => {
        this.waiting = false;
        if (this.editor.isDestroyed || !this.applies() || !this.textHasFocus()) return;
        this.current = '';
        this.shown = true;
      }, delay);
    },

    hide() {
      clearTimeout(this.timer);
      this.waiting = false;
      this.shown = false;
      this.menu = '';
    },

    onPointerdown(event) {
      if (event.button !== 0 || !this.editor.view.dom.contains(event.target)) return;
      this.busy = 'press';
      this.hide();
    },
    onDragstart() {
      this.busy = 'drag';
      this.hide();
    },
    onRelease({ type }) {
      // The browser cancels the pointer when it starts to drag the text.
      if (!this.busy || (this.busy === 'drag' && type === 'pointercancel')) return;
      this.busy = '';
      this.delay = AFTER_POINTER;
      // The click may still change the selection, which starts the wait again.
      this.last = null;
      this.follow();
    },

    onKeydown(event) {
      this.delay = AFTER_KEYS;
      const inText = this.editor.view.dom.contains(event.target);
      const inBar = this.shown && this.$refs.bar.$refs.panel.contains(event.target);
      if (!inText && !inBar) return;
      let used = false;
      if (this.menu) used = this.onMenuKey(event);
      else if (inBar) used = this.onBarKey(event);
      else if (event.key === 'F10' && event.altKey) used = this.enterBar();
      if (!used) return;
      event.preventDefault();
      event.stopPropagation();
    },

    onMenuKey(event) {
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
      return this.$refs.list.handleKey(event)
        // A letter would replace the selected text.
        || (plain && event.key.length === 1);
    },

    buttons() {
      return Array.from(this.$refs.bar.$refs.panel.querySelectorAll('button:not([disabled])'));
    },
    tabindex(id) {
      return this.current === id ? 0 : -1;
    },
    focusButton(button) {
      this.current = button.dataset.button;
      button.focus();
    },

    enterBar() {
      if (!this.applies()) return false;
      this.shown = true;
      this.$nextTick(() => this.$refs.bar.reposition().then(() => {
        const [first] = this.shown ? this.buttons() : [];
        if (first) this.focusButton(first);
      }));
      return true;
    },

    onBarKey(event) {
      const buttons = this.buttons();
      const at = buttons.indexOf(document.activeElement);
      const { key } = event;
      const next = {
        ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1,
      }[key];
      if (next !== undefined) {
        this.focusButton(buttons[(next + buttons.length) % buttons.length]);
        return true;
      }
      if (key === 'ArrowDown' && document.activeElement.getAttribute('aria-haspopup')) {
        this.toggleMenu(document.activeElement.dataset.button);
        return true;
      }
      if (key === 'Tab') {
        this.editor.view.focus();
        return true;
      }
      return false;
    },

    onBarClose(reason) {
      // Presses elsewhere are seen to by `onPointerdown` and by losing focus.
      if (reason !== 'escape') return;
      if (this.barHasFocus()) {
        this.editor.view.focus();
        return;
      }
      this.dismissed = true;
      this.hide();
    },

    toggleMark(id) {
      // Not the mark's own `toggle`, which takes the focus back to the text.
      this.editor.commands.toggleMark(id);
    },
    link() {
      this.editor.emit('openLink');
    },
    toggleMenu(name) {
      this.menu = this.menu === name ? '' : name;
    },
    choose(item) {
      const { menu, kind } = this;
      this.menu = '';
      if (menu === 'more') this.toggleMark(item.id);
      // The same kind again would lose what it holds, such as a tick.
      else if (!kind || kind.id !== item.id) {
        turnInto(this.editor, this.kinds.find(({ id }) => id === item.id));
      }
    },
  },
};
</script>
