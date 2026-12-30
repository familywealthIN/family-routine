<template>
  <div class="weekday-selector" :class="{ 'weekday-selector--compact': isCompact }">
    <button
      type="button"
      class="week-step"
      aria-label="Earlier week"
      title="Earlier week"
      data-testid="week-earlier"
      :disabled="isLoading"
      @click="stepWeek(-1)"
    ><i class="rn-mi">chevron_left</i></button>
    <div
      v-for="(weekDay, i) in weekDays"
      :key="weekDay.day"
      :data-testid="`weekday-${weekDay.fullDate}`"
      :style="cellStyle"
      @click="onClick(i)"
      @pointerdown="pressStart(weekDay)"
      @pointerup="pressEnd"
      @pointerleave="pressEnd"
      @pointercancel="pressEnd"
      @contextmenu="onContextMenu(weekDay, $event)"
      :class="['day-column', { active: weekDay.isActive, disabled: isLoading }]"
    >
      <div class="day-label">{{ weekDay.day }}</div>
      <div class="ring-container" :style="ringStyle">
        <svg :viewBox="`0 0 ${svgSize} ${svgSize}`" class="rings-svg">
          <!-- Track circles (background) -->
          <circle
            :cx="center" :cy="center" :r="ringG.radius"
            fill="none" :stroke="trackColor" :stroke-width="strokeWidth"
          />
          <circle
            :cx="center" :cy="center" :r="ringK.radius"
            fill="none" :stroke="trackColor" :stroke-width="strokeWidth"
          />
          <circle
            :cx="center" :cy="center" :r="ringD.radius"
            fill="none" :stroke="trackColor" :stroke-width="strokeWidth"
          />
          <!-- Value circles (filled progress) -->
          <circle
            :cx="center" :cy="center" :r="ringG.radius"
            fill="none" stroke="#2196F3" :stroke-width="strokeWidth"
            :stroke-dasharray="ringG.circumference"
            :stroke-dashoffset="getRingOffset(weekDay.fullDate, 'G', ringG.circumference)"
            stroke-linecap="round"
            class="ring-value"
          />
          <circle
            :cx="center" :cy="center" :r="ringK.radius"
            fill="none" stroke="#E53935" :stroke-width="strokeWidth"
            :stroke-dasharray="ringK.circumference"
            :stroke-dashoffset="getRingOffset(weekDay.fullDate, 'K', ringK.circumference)"
            stroke-linecap="round"
            class="ring-value"
          />
          <circle
            :cx="center" :cy="center" :r="ringD.radius"
            fill="none" stroke="#4caf50" :stroke-width="strokeWidth"
            :stroke-dasharray="ringD.circumference"
            :stroke-dashoffset="getRingOffset(weekDay.fullDate, 'D', ringD.circumference)"
            stroke-linecap="round"
            class="ring-value"
          />
        </svg>
        <div class="day-number">{{ weekDay.dayNumber }}</div>
        <!--
          A skipped day is not a failed one, so it does not read as an empty
          ring. The pause overlay covers the rings entirely — their value for a
          skipped day is noise.
        -->
        <div
          v-if="isSkipped(weekDay.fullDate)"
          class="day-skipped"
          :data-testid="`weekday-skipped-${weekDay.fullDate}`"
          title="Routines are paused for this day"
        >
          <i class="rn-mi">pause</i>
        </div>
      </div>
    </div>
    <button
      type="button"
      class="week-step"
      aria-label="Later week"
      title="Later week"
      data-testid="week-later"
      :disabled="isLoading || !hasLaterWeek"
      @click="stepWeek(1)"
    ><i class="rn-mi">chevron_right</i></button>
  </div>
</template>

<script>
import moment from 'moment';

/**
 * How much cell there is around the ring in the compact (header) form: the
 * design's iPad and desktop frames both draw a 28px ring in a 38px cell. The
 * cell does not stretch there — the strip sits beside the date at a 40px pitch
 * (38 + the 2px gap), it does not spread across the row.
 */
const CELL_SURROUND = 10;

export default {
  name: 'OrganismWeekdaySelector',

  props: {
    selectedDate: {
      type: String,
      default: () => moment().format('DD-MM-YYYY'),
    },
    weekStimuliMap: {
      type: Object,
      default: () => ({}),
    },
    loadingDay: {
      type: Number,
      default: null,
    },
    isLoading: {
      type: Boolean,
      default: false,
    },
    /**
     * Ring diameter in px. Null keeps the responsive default (36 on phone,
     * 48 above) — the Routine Focus header asks for its own size instead,
     * because there the strip sits in a 64px row, not on its own line.
     */
    ringSize: {
      type: Number,
      default: null,
    },
    /**
     * Days (DD-MM-YYYY) whose routines are paused. Drawn as a pause overlay.
     */
    skippedDates: {
      type: Array,
      default: () => [],
    },
    /**
     * Which cell can be long-pressed. Only today's routines can be skipped —
     * `skipRoutine` takes the day's routine document id and the quota is counted
     * from the week start to today, so arming the gesture on another day would
     * promise something the server will refuse.
     */
    todayDate: {
      type: String,
      default: null,
    },
    /** How long a press has to be held before it counts as a long press. */
    longPressMs: {
      type: Number,
      default: 520,
    },
  },
  data() {
    const svgSize = 48;
    const center = svgSize / 2;
    const strokeWidth = 2;
    const radiusD = 18;
    const radiusK = 20;
    const radiusG = 22;
    return {
      weekDays: [],
      svgSize,
      center,
      strokeWidth,
      trackColor: 'rgba(0,0,0,0.08)',
      ringD: { radius: radiusD, circumference: 2 * Math.PI * radiusD },
      ringK: { radius: radiusK, circumference: 2 * Math.PI * radiusK },
      ringG: { radius: radiusG, circumference: 2 * Math.PI * radiusG },
      pressTimer: null,
      // A long press that fired must swallow the click that follows it,
      // otherwise the gesture both opens the skip sheet AND selects the day.
      suppressClick: false,
    };
  },
  beforeDestroy() {
    this.pressEnd();
  },
  computed: {
    /**
     * A host that names its own ring size is the Routine Focus header, where the
     * strip is a seven-cell row beside the date rather than a full-width band.
     * That is the only thing the two forms differ by, so it keys off the one
     * prop already plumbed for it instead of a second `variant`.
     */
    isCompact() {
      return !!this.ringSize;
    },
    ringStyle() {
      if (!this.ringSize) return {};
      return { width: `${this.ringSize}px`, height: `${this.ringSize}px` };
    },
    /** The strip browses back from today's week; there is nothing after it yet. */
    hasLaterWeek() {
      return this.weekStartOf(this.selectedDate).isBefore(this.weekStartOf(this.todayDate));
    },
    cellStyle() {
      if (!this.isCompact) return {};
      return { flex: '0 0 auto', width: `${this.ringSize + CELL_SURROUND}px` };
    },
  },
  watch: {
    selectedDate: {
      handler(newDate, oldDate) {
        if (!oldDate) {
          // Initial load — full build
          this.weekDays = this.buildWeekdays();
          return;
        }
        // By the strip's own week, Sunday to Saturday. ISO weeks start on Monday,
        // so they kept a Saturday's strip on screen for the Sunday after it.
        if (this.weekStartOf(newDate).isSame(this.weekStartOf(oldDate), 'day')) {
          // Same week — only toggle active flag (optimistic, no rebuild)
          const selectedWeekday = moment(newDate, 'DD-MM-YYYY').weekday();
          this.weekDays = this.weekDays.map((day, i) => ({
            ...day,
            isActive: selectedWeekday === i,
          }));
        } else {
          // Different week — full rebuild needed
          this.weekDays = this.buildWeekdays();
        }
      },
      immediate: true,
    },
  },
  methods: {
    /** The Sunday a day's strip starts on; no date means the real today. */
    weekStartOf(date) {
      return (date ? moment(date, 'DD-MM-YYYY') : moment()).startOf('week');
    },
    /**
     * Open the week before or after. It lands on that week's day nearest to
     * where the user was: Saturday going back, Sunday going forward, and today
     * once its week is reached. So on a Sunday, yesterday's open task and last
     * week's goal are one tap away.
     */
    stepWeek(direction) {
      if (this.isLoading || (direction > 0 && !this.hasLaterWeek)) return;
      const start = this.weekStartOf(this.selectedDate).add(direction, 'weeks');
      const today = this.todayDate ? moment(this.todayDate, 'DD-MM-YYYY') : moment();
      let day = start;
      if (direction < 0) day = start.clone().add(6, 'days');
      else if (start.isSame(this.weekStartOf(this.todayDate), 'day')) day = today;
      this.$emit('date-selected', day.format('DD-MM-YYYY'));
    },
    buildWeekdays() {
      const weekDays = [];
      const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const currentDate = moment(this.selectedDate, 'DD-MM-YYYY');
      const selectedWeekday = currentDate.weekday();
      const weekStart = currentDate.clone().startOf('week');

      dayLabels.forEach((day, i) => {
        const dayMoment = moment(weekStart).add(i, 'days');
        weekDays.push({
          dayNumber: dayMoment.format('D'),
          fullDate: dayMoment.format('DD-MM-YYYY'),
          isActive: selectedWeekday === i,
          day,
        });
      });

      return weekDays;
    },
    isSkipped(date) {
      return (this.skippedDates || []).indexOf(date) >= 0;
    },
    /** Only today arms the gesture — see the `todayDate` prop. */
    canLongPress(weekDay) {
      return !!this.todayDate && !!weekDay && weekDay.fullDate === this.todayDate;
    },
    pressStart(weekDay) {
      this.pressEnd();
      // A new press is a new gesture. A touch long press or a right-click is not
      // always followed by a click, and a flag left over from one would swallow
      // the next tap on a day.
      this.suppressClick = false;
      if (this.isLoading || !this.canLongPress(weekDay)) return;
      this.pressTimer = setTimeout(() => {
        this.pressTimer = null;
        this.firePress(weekDay);
      }, this.longPressMs);
    },
    pressEnd() {
      if (this.pressTimer) {
        clearTimeout(this.pressTimer);
        this.pressTimer = null;
      }
    },
    /** Pointer users get the same sheet from the context menu. */
    onContextMenu(weekDay, event) {
      if (!this.canLongPress(weekDay)) return;
      if (event && event.preventDefault) event.preventDefault();
      this.pressEnd();
      this.firePress(weekDay);
    },
    /**
     * The cells cannot be selected (see `.day-column`), but a selection the
     * browser began before the press fired would carry on over the sheet it
     * opens, so it goes too.
     */
    firePress(weekDay) {
      this.suppressClick = true;
      const selection = typeof window !== 'undefined' && window.getSelection && window.getSelection();
      if (selection && selection.removeAllRanges) selection.removeAllRanges();
      this.$emit('long-press', weekDay.fullDate);
    },
    onClick(index) {
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      if (this.isLoading) return;
      this.handleDateSelect(index);
    },
    handleDateSelect(index) {
      if (this.weekDays[index] && this.weekDays[index].isActive) {
        return; // Already selected — no-op
      }

      const newDate = this.weekDays[index].fullDate;

      // Optimistic: immediately update active state
      this.weekDays = this.weekDays.map((weekDay, i) => ({
        ...weekDay,
        isActive: i === index,
      }));

      this.$emit('date-selected', newDate);
    },
    getRingOffset(dateStr, stimulus, circumference) {
      const stimuli = this.weekStimuliMap[dateStr];
      if (!stimuli) {
        return circumference;
      }
      const value = stimuli[stimulus] || 0;
      const pct = Math.min(Math.max(value, 0), 100);
      return circumference * (1 - pct / 100);
    },
  },
};
</script>

<style scoped>
.weekday-selector {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0px 4px 4px;
}

.day-column {
  display: flex;
  flex-direction: column;
  align-items: center;
  cursor: pointer;
  padding: 12px 2px;
  border-radius: 12px;
  transition: background-color 0.2s ease;
  flex: 1;
  min-width: 0;
  /* Holding today opens Skip Day. Without these the same hold selects the day's
     label and number (and on iOS raises the callout), and the selection spreads
     over the sheet the press just opened. */
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}

.day-column:hover {
  background-color: rgba(0, 0, 0, 0.04);
}

.week-step {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: none;
  color: rgba(0, 0, 0, 0.45);
  cursor: pointer;
}

/* The full height of the strip answers, not just the arrow. */
.week-step::after {
  content: '';
  position: absolute;
  inset: -14px -4px;
}

.week-step .rn-mi {
  font-size: 20px;
}

.week-step:hover {
  background-color: rgba(0, 0, 0, 0.04);
}

.week-step:disabled {
  background: none;
  color: rgba(0, 0, 0, 0.16);
  cursor: default;
}

.day-column.active {
  background-color: rgba(255, 255, 255, 0.95);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
}

.day-column.disabled {
  opacity: 0.5;
  cursor: not-allowed;
  pointer-events: none;
}

.day-label {
  font-size: 11px;
  font-weight: 500;
  color: rgba(0, 0, 0, 0.45);
  margin-bottom: 2px;
  text-transform: capitalize;
}

.day-column.active .day-label {
  color: rgba(0, 0, 0, 0.7);
  font-weight: 600;
}

.ring-container {
  position: relative;
  width: 48px;
  height: 48px;
}

.rings-svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.ring-value {
  transition: stroke-dashoffset 0.5s ease;
}

.day-number {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-size: 14px;
  font-weight: 500;
  color: rgba(0, 0, 0, 0.6);
  pointer-events: none;
}

.day-skipped {
  position: absolute;
  top: 2px;
  right: 2px;
  bottom: 2px;
  left: 2px;
  border-radius: 50%;
  background: #fff3e0;
  color: #e68900;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.day-skipped .rn-mi {
  font-size: 15px;
}

.day-column.active .day-number {
  font-weight: 700;
  color: rgba(0, 0, 0, 0.85);
}

/*
  The compact (Routine Focus header) form. Seven 38px cells at a 40px pitch with
  10px labels and 11px numbers — the same figures on iPad and desktop. The full
  form's 11px/14px type belongs to the legacy dashboard's 48px strip, and reading
  it into the header stretched every cell to 50px.
*/
.weekday-selector--compact {
  justify-content: center;
  gap: 2px;
  padding: 0;
}

.weekday-selector--compact .day-column {
  padding: 3px 0;
}

.weekday-selector--compact .day-label {
  font-size: 10px;
}

.weekday-selector--compact .day-number {
  font-size: 11px;
}

/* Mobile: smaller rings */
@media (max-width: 600px) {
  .ring-container {
    width: 36px;
    height: 36px;
  }

  .day-label {
    font-size: 10px;
  }

  .day-number {
    font-size: 11px;
  }

  /* 4px, not 8. On Home this cell sits in a strip whose height is fixed from
     outside (`WEEK_STRIP_OPEN_PX`), so its padding does not make the strip
     taller — it just pushed the rings up against the top and left a dead band
     underneath. Measured: 69px of cell inside an 80px strip. */
  .day-column {
    padding: 4px 1px;
  }
}
</style>
