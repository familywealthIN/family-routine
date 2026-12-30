<!--
  The list inside a menu panel. Focus stays in the editor (or in the panel's
  own search field), so keys arrive through `handleKey` rather than here.

  Items: { id, title, hint, icon, glyph, group, shortcut, active, danger,
  disabled }. `select` is emitted with the item.
-->
<template>
  <div
    class="rn-md-menu"
    role="listbox"
    :aria-label="label || undefined"
  >
    <template v-for="(item, i) in items">
      <div
        v-if="item.group && (i === 0 || items[i - 1].group !== item.group)"
        :key="`group-${item.group}-${i}`"
        class="rn-md-menu__group"
        role="presentation"
      >
        {{ item.group }}
      </div>
      <button
        :id="`${uid}-${i}`"
        :key="item.id"
        ref="rows"
        type="button"
        role="option"
        tabindex="-1"
        class="rn-md-menu__item"
        :class="{
          'rn-md-menu__item--current': i === current,
          'rn-md-menu__item--danger': item.danger,
        }"
        :aria-selected="i === current ? 'true' : 'false'"
        :disabled="item.disabled"
        :data-item="item.id"
        @mousemove="current = i"
        @click="choose(item)"
      >
        <menu-icon
          v-if="item.icon || item.glyph"
          class="rn-md-menu__icon"
          :icon="item.icon"
          :glyph="item.glyph"
        />
        <span class="rn-md-menu__text">
          <span class="rn-md-menu__title">{{ item.title }}</span>
          <span
            v-if="item.hint"
            class="rn-md-menu__hint"
          >{{ item.hint }}</span>
        </span>
        <menu-icon
          v-if="item.active"
          class="rn-md-menu__check"
          icon="check"
        />
        <span
          v-else-if="item.shortcut"
          class="rn-md-menu__shortcut"
        >{{ item.shortcut }}</span>
      </button>
    </template>
    <div
      v-if="!items.length"
      class="rn-md-menu__empty"
    >
      {{ emptyText }}
    </div>
  </div>
</template>

<script>
import MenuIcon from './MenuIcon';

let instances = 0;

export default {
  name: 'MenuList',
  components: { MenuIcon },

  props: {
    items: { type: Array, required: true },
    label: { type: String, default: '' },
    emptyText: { type: String, default: 'No results' },
  },

  data() {
    instances += 1;
    return { current: 0, uid: `rn-md-menu-${instances}` };
  },

  computed: {
    /** For `aria-activedescendant` on whatever holds the focus. */
    currentId() {
      return this.items.length ? `${this.uid}-${this.current}` : '';
    },
    signature() {
      return this.items.map(item => item.id).join();
    },
  },

  watch: {
    signature: { handler: 'reset', immediate: true },
    current() {
      this.$nextTick(() => {
        const row = this.$el.querySelector('.rn-md-menu__item--current');
        if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
      });
    },
  },

  methods: {
    reset() {
      const first = this.items.findIndex(item => !item.disabled);
      this.current = Math.max(0, first);
    },

    choose(item) {
      if (item && !item.disabled) this.$emit('select', item);
    },

    move(step) {
      const { length } = this.items;
      for (let i = 1; i <= length; i += 1) {
        const next = (this.current + step * i + length * i) % length;
        if (!this.items[next].disabled) {
          this.current = next;
          return;
        }
      }
    },

    /** Returns true when the key was the menu's. */
    handleKey(event) {
      if (!this.items.length || event.isComposing) return false;
      const emacs = event.ctrlKey && !event.metaKey && !event.altKey;
      if (event.key === 'ArrowDown' || (emacs && event.key === 'n')) this.move(1);
      else if (event.key === 'ArrowUp' || (emacs && event.key === 'p')) this.move(-1);
      else if (event.key === 'Enter' || event.key === 'Tab') this.choose(this.items[this.current]);
      else return false;
      event.preventDefault();
      return true;
    },
  },
};
</script>
