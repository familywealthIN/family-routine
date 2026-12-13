/**
 * D-01: a week goal created on a Sunday was filed under the previous week, so
 * the focused routine's WEEK tab never showed it. The Add-task sheet's chip was
 * put on the app's week in bf03b9d (DateSelector used ISO, Mon-Sun), but the
 * date Save plan actually sends to addGoalItem is derived HERE: the plan goal
 * is keyed off its first timeline entry, not off the chip
 * (AiGoalPlanFormContainer.handleSaveGoals passes planTitleGoalData.date
 * straight to $goals.addGoalItem). The app's week runs Sunday to Saturday and
 * is keyed by its Friday — the same key periodGoalDates gives the home cascade
 * and goalDatePeriod — so an ISO week here would file a Sunday plan under last
 * Friday again and /home would find nothing.
 */
/* eslint-env jest */
jest.mock('vue-radar', () => ({}));
jest.mock('vue-easymde', () => ({}));

const AiGoalPlanForm = require('./AiGoalPlanForm.vue').default;
const { periodGoalDates } = require('../../utils/getDates');

// A generated week plan, shaped the way generateMilestonePlan returns one:
// daily entries from the user's today to the end of the timeframe.
const planFrom = (entryDates, period = 'week') => ({
  selectedPeriod: period,
  localMilestoneData: {
    period,
    title: 'Close out the 1.2.4 beta',
    entries: entryDates.map((date, i) => ({ period: 'day', date, body: `Day ${i + 1}` })),
  },
});

const daysTo = (from, to) => {
  const dates = [];
  for (let day = from; day <= to; day += 1) {
    dates.push(`${String(day).padStart(2, '0')}-11-2026`);
  }
  return dates;
};

describe('OrganismAiGoalPlanForm week plan key (D-01)', () => {
  // Sun 1 Nov 2026 21:10, the beta repro's clock.
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-01T21:10:00Z'), doNotFake: ['nextTick', 'queueMicrotask'] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Sun 1 Nov - Sat 7 Nov 2026: whichever day of that week the plan starts on,
  // it belongs to the week keyed by Friday 6 Nov.
  const FIRST_WEEK_OF_NOVEMBER = [
    ['Sunday', 1],
    ['Monday', 2],
    ['Tuesday', 3],
    ['Wednesday', 4],
    ['Thursday', 5],
    ['Friday', 6],
    ['Saturday', 7],
  ];

  it.each(FIRST_WEEK_OF_NOVEMBER)('a plan starting %s 0%s Nov is keyed 06-11-2026', (_, day) => {
    const vm = planFrom(daysTo(day, 7));
    const first = vm.localMilestoneData.entries[0].date;

    expect(AiGoalPlanForm.computed.planTitleGoalData.call(vm)).toEqual({
      period: 'week',
      date: '06-11-2026',
    });
    expect(AiGoalPlanForm.computed.planTitleGoalData.call(vm).date)
      .toBe(periodGoalDates('week', first));
  });

  it('hands Save plan the week key, not the day the plan starts on', () => {
    const vm = planFrom(daysTo(1, 7));
    vm.selectedTaskRef = 'task-1';
    vm.selectedGoalRef = null;
    vm.planTitleGoalData = AiGoalPlanForm.computed.planTitleGoalData.call(vm);
    vm.$emit = jest.fn();

    AiGoalPlanForm.methods.saveGoals.call(vm);

    expect(vm.$emit).toHaveBeenCalledWith('save-goals', expect.objectContaining({
      planTitleGoalData: { period: 'week', date: '06-11-2026' },
    }));
  });

  it('leaves a plan started on Saturday 31 Oct in the week of 25-31 Oct', () => {
    const vm = planFrom(['31-10-2026']);

    expect(AiGoalPlanForm.computed.planTitleGoalData.call(vm).date).toBe('30-10-2026');
  });

  it('offers the month above the week as the parent period', () => {
    const vm = planFrom(daysTo(1, 7));

    expect(AiGoalPlanForm.computed.planTitlePeriodData.call(vm)).toEqual({
      period: 'month',
      date: '30-11-2026',
    });
  });

  it('keys month and year plans by the end of their period', () => {
    expect(AiGoalPlanForm.computed.planTitleGoalData.call(planFrom(daysTo(1, 7), 'month')))
      .toEqual({ period: 'month', date: '30-11-2026' });
    expect(AiGoalPlanForm.computed.planTitleGoalData.call(planFrom(daysTo(1, 7), 'year')))
      .toEqual({ period: 'year', date: '31-12-2026' });
  });
});
