<template>
  <!--
    "Take points from other routines", the second sheet over the Routines editor.

    A day is worth 100 points across every routine, so once they are all given
    out a new routine could only be saved by leaving the editor, lowering another
    one and typing everything again. This sheet makes the room from inside it:
    the points this routine is to get on top, every other routine below with a
    stepper, and a suggested split already filled in.

    Purely presentational and nothing is saved from here. `confirm` hands the
    chosen points and the lowered routines back, and the container writes them
    together with the routine itself.
  -->
  <responsive-sheet
    class="rn-rps"
    :open="open"
    :shell="shell"
    :width="480"
    title="Take points from other routines"
    data-testid="points-sheet"
    @close="$emit('close')"
  >
    <div class="rn-rps__intro" data-testid="points-intro">{{ intro }}</div>

    <div class="rn-rps__row rn-rps__row--own" data-testid="points-own">
      <div class="rn-rps__text">
        <div class="rn-rps__name">{{ routineName || 'New routine' }}</div>
        <div class="rn-rps__sub">This routine</div>
      </div>
      <div class="rn-rps__stepper">
        <button
          type="button"
          class="rn-mi rn-rps__round"
          :disabled="wanted <= 1"
          :aria-label="`Fewer points for ${routineName || 'this routine'}`"
          data-testid="points-own-down"
          @click="stepWanted(-1)"
        >remove</button>
        <div class="rn-rps__value" data-testid="points-own-value">
          <i class="rn-mi rn-rps__glyph">diamond</i>{{ wanted }}
        </div>
        <button
          type="button"
          class="rn-mi rn-rps__round"
          :disabled="wanted >= mostRoom"
          :aria-label="`More points for ${routineName || 'this routine'}`"
          data-testid="points-own-up"
          @click="stepWanted(1)"
        >add</button>
      </div>
    </div>

    <div class="rn-rps__label-row">
      <div class="rn-rps__label">OTHER ROUTINES</div>
      <button
        v-if="differs"
        type="button"
        class="rn-rps__suggest"
        data-testid="points-suggest"
        @click="suggest"
      >Suggest a split</button>
    </div>

    <div class="rn-rps__list">
      <div
        v-for="row in rows"
        :key="row.id"
        class="rn-rps__row"
        data-testid="points-row"
      >
        <div class="rn-rps__text">
          <div class="rn-rps__name">{{ row.name }}</div>
          <div class="rn-rps__sub">
            {{ row.time }}<span v-if="row.to < row.from" class="rn-rps__was" data-testid="points-was"> · was {{ row.from }}</span>
          </div>
        </div>
        <div class="rn-rps__stepper">
          <button
            type="button"
            class="rn-mi rn-rps__round"
            :disabled="row.to <= 1"
            :aria-label="`Fewer points for ${row.name}`"
            data-testid="points-down"
            @click="stepRow(row, -1)"
          >remove</button>
          <div class="rn-rps__value" data-testid="points-value">{{ row.to }}</div>
          <button
            type="button"
            class="rn-mi rn-rps__round"
            :disabled="row.to >= row.from"
            :aria-label="`More points for ${row.name}`"
            data-testid="points-up"
            @click="stepRow(row, 1)"
          >add</button>
        </div>
      </div>
    </div>

    <template v-slot:footer>
      <div class="rn-rps__foot">
        <div
          class="rn-rps__status"
          :class="{ 'rn-rps__status--short': short > 0 }"
          role="status"
          data-testid="points-status"
        >{{ statusText }}</div>
        <button
          type="button"
          class="rn-rps__confirm"
          :disabled="short > 0"
          data-testid="points-confirm"
          @click="confirm"
        >{{ saves ? 'Save routine' : 'Use these points' }}</button>
      </div>
    </template>
  </responsive-sheet>
</template>

<script>
import ResponsiveSheet from '../../molecules/ResponsiveSheet/ResponsiveSheet.vue';
import {
  DAILY_POINTS_BUDGET,
  POINTS_MAX,
  POINTS_MIN,
  freeablePoints,
  sortByTime,
  takePoints,
} from '../../utils/dayDial';

const points = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;

export default {
  name: 'OrganismRoutinePointsSheet',

  components: { ResponsiveSheet },

  props: {
    open: { type: Boolean, default: false },
    /** phone | tablet | desktop. Drives bottom sheet vs 480px dialog. */
    shell: { type: String, default: 'phone' },
    /** The name typed in the editor so far; may still be empty. */
    routineName: { type: String, default: '' },
    /** The points the routine should get. Adjustable here. */
    points: { type: Number, default: POINTS_MIN },
    /** What the day has left for it before anything is taken. Can be negative. */
    room: { type: Number, default: 0 },
    /** Every OTHER routine: `{ id, name, time, points }`. */
    routines: { type: Array, default: () => [] },
    /** A split chosen earlier, `{ [id]: points }`, to go on from. */
    taken: { type: Object, default: null },
    /** Confirming also saves the routine: it was opened by the editor's Save. */
    saves: { type: Boolean, default: false },
  },

  data() {
    return {
      wanted: POINTS_MIN,
      /** routine id -> the points it would keep. */
      draft: {},
      /** The user has set a row themselves; stop re-splitting it for them. */
      touched: false,
    };
  },

  computed: {
    /** The most this routine can get once every other one is down to 1. */
    mostRoom() {
      return Math.min(POINTS_MAX, this.room + freeablePoints(this.routines));
    },
    rows() {
      return sortByTime(this.routines).map((routine) => {
        const from = Number(routine.points) || 0;
        const id = String(routine.id);
        return {
          id,
          name: routine.name || 'Untitled routine',
          time: routine.time,
          from,
          to: id in this.draft ? this.draft[id] : from,
        };
      });
    },
    /** The routines worth the most give first (`takePoints`). */
    suggestion() {
      return takePoints(this.routines, this.wanted - this.room);
    },
    /** The rows are not the suggested split, so offering it does something. */
    differs() {
      return this.rows.some(({ id, from, to }) => (
        to !== (id in this.suggestion ? this.suggestion[id] : from)
      ));
    },
    freed() {
      return this.rows.reduce((sum, row) => sum + (row.from - row.to), 0);
    },
    /** Points still missing. Below zero, that many stay free in the day. */
    short() {
      return this.wanted - this.room - this.freed;
    },
    intro: () => `A day has ${DAILY_POINTS_BUDGET} points for all routines together. Lower others to make room for this one. Each keeps at least ${POINTS_MIN}.`,
    statusText() {
      if (this.short > 0) return `${points(this.short)} still to take`;
      const base = this.freed ? `Takes ${points(this.freed)}` : 'Nothing to take';
      return this.short < 0 ? `${base}, ${-this.short} left over` : base;
    },
  },

  watch: {
    open: {
      immediate: true,
      handler(isOpen) {
        if (isOpen) this.reset();
      },
    },
  },

  methods: {
    reset() {
      this.wanted = Math.max(POINTS_MIN, Math.min(this.points, this.mostRoom));
      if (this.taken) {
        this.draft = { ...this.taken };
        this.touched = this.differs;
      } else {
        this.suggest();
      }
    },

    suggest() {
      this.draft = { ...this.suggestion };
      this.touched = false;
    },

    stepWanted(direction) {
      const next = this.wanted + direction;
      if (next < POINTS_MIN || next > this.mostRoom) return;
      this.wanted = next;
      // Follow with a new split, unless the rows are the user's own by now.
      if (!this.touched) this.suggest();
    },

    /** Up only to what the routine has today: this sheet takes, it never gives. */
    stepRow(row, direction) {
      const next = row.to + direction;
      if (next < POINTS_MIN || next > row.from) return;
      this.draft = { ...this.draft, [row.id]: next };
      this.touched = true;
    },

    confirm() {
      if (this.short > 0) return;
      this.$emit('confirm', {
        points: this.wanted,
        moved: this.rows
          .filter((row) => row.to < row.from)
          .map(({
            id, name, from, to,
          }) => ({
            id, name, from, to,
          })),
      });
    },
  },
};
</script>

<style>
/* It opens over the editor, which owns `top: 48px`; a little lower, so the two
   sheets read as two. */
.rn-rps .rn-rsheet__panel--sheet {
  max-height: 84%;
}

.rn-rps__intro {
  font-size: 13px;
  line-height: 1.5;
  color: rgba(0, 0, 0, .6);
}

.rn-rps__row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 6px 12px;
  box-sizing: border-box;
  background: #fff;
}

.rn-rps__row + .rn-rps__row {
  border-top: 1px solid rgba(0, 0, 0, .06);
}

.rn-rps__row--own {
  margin-top: 12px;
  border-radius: 14px;
  background: rgba(40, 139, 213, .08);
}

.rn-rps__text {
  flex: 1;
  min-width: 0;
}

.rn-rps__name {
  font-size: 14px;
  font-weight: 600;
  color: #222;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rn-rps__sub {
  margin-top: 2px;
  font-size: 12px;
  color: rgba(0, 0, 0, .5);
}

.rn-rps__was {
  color: #288bd5;
  font-weight: 600;
}

.rn-rps__label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  margin-top: 14px;
}

.rn-rps__label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .5px;
  color: rgba(0, 0, 0, .45);
}

.rn-rps__suggest {
  height: 32px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  color: #288bd5;
  cursor: pointer;
}

.rn-rps__list {
  margin-top: 4px;
  border: 1px solid rgba(0, 0, 0, .08);
  border-radius: 12px;
  overflow: hidden;
}

.rn-rps__stepper {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.rn-rps__round {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #f5f5f5;
  color: rgba(0, 0, 0, .7);
  font-size: 20px;
  cursor: pointer;
}

.rn-rps__row--own .rn-rps__round {
  background: #fff;
}

.rn-rps__round[disabled] {
  color: rgba(0, 0, 0, .2);
  cursor: default;
}

.rn-rps__value {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 40px;
  font-size: 17px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.rn-rps__glyph {
  font-size: 16px;
  color: #288bd5;
}

.rn-rps__foot {
  display: flex;
  align-items: center;
  gap: 12px;
}

.rn-rps__status {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: rgba(0, 0, 0, .6);
}

.rn-rps__status--short {
  color: #d32f2f;
}

.rn-rps__confirm {
  height: 44px;
  padding: 0 20px;
  border: 0;
  border-radius: 22px;
  background: #288bd5;
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.rn-rps__confirm[disabled] {
  background: rgba(0, 0, 0, .2);
  cursor: default;
}
</style>
