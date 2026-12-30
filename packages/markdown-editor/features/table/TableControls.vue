<!--
  The handles of the row and the column at the pointer, or at the cursor where
  there is no pointer, with their menus, and the bars that add a row or a
  column at the end. They lie over the text in a layer that clips, so they can
  never make anything scroll. Their clicks stop there: a button may be gone
  before the click is at a dialog around the editor, which would take it for a
  click outside and close.
-->
<template>
  <div
    class="rn-md-table-layer"
    :class="{ 'rn-md-table-layer--touch': context.isTouch }"
    contenteditable="false"
    @mousedown.prevent
    @click.stop
  >
    <template v-if="places">
      <div
        v-if="menu && places[`${menu}Mark`]"
        class="rn-md-table-mark"
        :style="places[`${menu}Mark`]"
      />
      <button
        v-for="kind in handles"
        :key="kind"
        :ref="kind"
        type="button"
        tabindex="-1"
        class="rn-md-table-handle"
        :class="[`rn-md-table-handle--${kind}`, { 'rn-md-table-handle--open': menu === kind }]"
        :style="places[kind]"
        :aria-label="kind === 'row' ? 'Row options' : 'Column options'"
        :title="kind === 'row' ? 'Row options' : 'Column options'"
        aria-haspopup="listbox"
        :aria-expanded="menu === kind ? 'true' : 'false'"
        @click="toggle(kind)"
      >
        <span class="rn-md-table-handle__grip">
          <menu-icon icon="more_horiz" />
        </span>
      </button>
      <template v-if="!context.isTouch && !menu">
        <button
          v-if="places.addRow"
          type="button"
          tabindex="-1"
          class="rn-md-table-add"
          :style="places.addRow"
          aria-label="Add a row"
          title="Add a row"
          @click="addRow"
        >
          <menu-icon icon="add" />
        </button>
        <button
          v-if="places.addColumn"
          type="button"
          tabindex="-1"
          class="rn-md-table-add"
          :style="places.addColumn"
          aria-label="Add a column"
          title="Add a column"
          @click="addColumn"
        >
          <menu-icon icon="add" />
        </button>
      </template>
    </template>

    <floating-panel
      :open="!!menu"
      :anchor="anchor"
      :editor="editor"
      :placement="menu === 'row' ? 'bottom-start' : 'bottom'"
      :max-height="500"
      role="presentation"
      panel-class="rn-md-table-menu"
      testid="table-menu"
      @close="close"
    >
      <menu-list
        ref="list"
        :items="items"
        :label="menu === 'row' ? 'Row options' : 'Column options'"
        @select="choose"
      />
    </floating-panel>
  </div>
</template>

<script>
import { FloatingPanel, MenuIcon, MenuList } from '../../core/ui';
import { columns, rows, run } from './commands';
import { boxAt, cellAtPoint, measure } from './geometry';
import { currentTable, isTable } from './grid';
import { itemsFor } from './menuItems';

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta'];

export default {
  name: 'TableControls',
  components: { FloatingPanel, MenuIcon, MenuList },

  props: {
    editor: { type: Object, required: true },
    context: { type: Object, required: true },
  },

  data: () => ({
    /** Styles of the controls, see `measure`, or null when there are none. */
    places: null,
    /** 'row' or 'column' while that menu is open. */
    menu: '',
    items: [],
  }),

  computed: {
    handles() {
      return ['row', 'column'].filter(kind => (
        this.places[kind] && (!this.menu || this.menu === kind)
      ));
    },
  },

  mounted() {
    const { root, isTouch } = this.context;
    const listen = (target, name, handler, options) => {
      target.addEventListener(name, handler, options);
      return () => target.removeEventListener(name, handler, options);
    };
    this.listeners = [
      listen(document, 'scroll', this.refresh, true),
      listen(window, 'resize', this.refresh),
    ];
    if (!isTouch) {
      this.listeners.push(
        listen(root, 'mousemove', this.follow),
        listen(root, 'mouseleave', this.leave),
        // Typing with the pointer at rest on the table: out of the way.
        listen(root, 'keydown', this.leave, true),
      );
    }
    this.editor.on('transaction', this.onTransaction);
    this.editor.on('focus', this.refresh);
    this.editor.on('blur', this.refresh);
  },

  beforeDestroy() {
    this.close();
    this.listeners.forEach(stop => stop());
    this.editor.off('transaction', this.onTransaction);
    this.editor.off('focus', this.refresh);
    this.editor.off('blur', this.refresh);
  },

  methods: {
    follow(event) {
      if (this.$el.contains(event.target)) return;
      // While a button is held, text or cells are being selected.
      this.pointer = event.buttons ? null : { x: event.clientX, y: event.clientY };
      this.refresh();
    },

    leave() {
      this.pointer = null;
      this.refresh();
    },

    onTransaction({ transaction }) {
      if (transaction.docChanged) this.close();
      this.refresh();
    },

    /** Finds the cell the controls are for, and puts them in their places. */
    refresh() {
      if (this.editor.isDestroyed) return;
      // An open menu stays with its row or column.
      if (!this.menu) this.target = this.editor.isEditable ? this.findTarget() : null;
      const { box, row, column } = this.target || {};
      this.places = box && box.isConnected ? measure(box, this.$el, row, column) : null;
    },

    /** `{ box, pos, row, column }`: the element of a table, and a cell in it. */
    findTarget() {
      const { state, view } = this.editor;
      if (this.context.isTouch) {
        const table = this.editor.isFocused && currentTable(state);
        return table ? { ...table, box: view.nodeDOM(table.pos) } : null;
      }
      const box = this.pointer && boxAt(view.dom, this.pointer);
      if (!box) return null;
      const pos = view.posAtDOM(box.querySelector('tbody'), 0) - 1;
      return isTable(state.doc.nodeAt(pos)) ? { box, pos, ...cellAtPoint(box, this.pointer) } : null;
    },

    /** The target as the commands take it. */
    table() {
      const { pos, row, column } = this.target;
      return {
        node: this.editor.state.doc.nodeAt(pos), pos, row, column,
      };
    },

    anchor() {
      return this.menu ? this.$refs[this.menu][0] : null;
    },

    toggle(kind) {
      const isSame = this.menu === kind;
      this.close();
      if (isSame) return;
      this.items = itemsFor(kind, this.table());
      this.menu = kind;
      document.addEventListener('keydown', this.onKeydown, true);
    },

    close() {
      if (!this.menu) return;
      this.menu = '';
      document.removeEventListener('keydown', this.onKeydown, true);
      this.refresh();
    },

    onKeydown(event) {
      if (event.key === 'Escape' || MODIFIERS.includes(event.key)) return;
      if (this.$refs.list.handleKey(event)) event.stopPropagation();
      // Any other key is writing, not choosing.
      else this.close();
    },

    choose({ change }) {
      this.change(change);
    },

    addRow() {
      this.change((tr, table) => rows.insert(tr, { ...table, column: 0 }, rows.count(table)));
    },

    addColumn() {
      this.change((tr, table) => columns.insert(tr, { ...table, row: 0 }, columns.count(table)));
    },

    change(change) {
      const table = this.table();
      this.close();
      // Focus first: without it the new cell is not scrolled into sight.
      this.editor.view.focus();
      run(this.editor, tr => change(tr, table));
    },
  },
};
</script>
