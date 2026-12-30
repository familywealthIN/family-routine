/**
 * A plan has a period of its own, decided by the server: with the toolbar left
 * on "day" it plans a week. The form used to save the goal above the plan with
 * the toolbar's period, so a week plan's goal was filed as a day goal and never
 * showed under Home's Week tab (beta run 29-12-2026).
 */
/* eslint-env jest */
jest.mock('vue-radar', () => ({}));

const AiGoalPlanForm = require('./AiGoalPlanForm.vue').default;

const WEEK_PLAN = {
  period: 'week',
  title: 'Publish the release notes',
  entries: [
    { date: '29-12-2026', title: 'Draft' },
    { date: '30-12-2026', title: 'Review' },
  ],
};

/** The computeds read each other, so give them one object to read from. */
const makeForm = (props = {}) => {
  const vm = {
    localMilestoneData: WEEK_PLAN,
    selectedPeriod: 'day',
    selectedTaskRef: 'task-1',
    selectedGoalRef: null,
    $emit: jest.fn(),
    ...props,
  };
  Object.keys(AiGoalPlanForm.computed).forEach((name) => {
    if (name in vm) return;
    const def = AiGoalPlanForm.computed[name];
    Object.defineProperty(vm, name, { get: () => (def.get || def).call(vm) });
  });
  Object.keys(AiGoalPlanForm.methods).forEach((name) => {
    if (!(name in vm)) vm[name] = AiGoalPlanForm.methods[name].bind(vm);
  });
  return vm;
};

const adopt = (vm) => AiGoalPlanForm.watch.planPeriodToAdopt.handler.call(vm, vm.planPeriodToAdopt);

describe('AiGoalPlanForm saves a plan with the plan’s own period', () => {
  it('files a week plan’s goal as a week goal while the toolbar says day', () => {
    const vm = makeForm();
    expect(vm.isValid).toBe(true);
    vm.saveGoals();
    const [event, payload] = vm.$emit.mock.calls[0];
    expect(event).toBe('save-goals');
    expect(payload.selectedGoalPeriod).toBe('week');
    // The Friday of the plan's week, where every week goal is dated.
    expect(payload.planTitleGoalData).toEqual({ date: '01-01-2027', period: 'week' });
  });

  it('dates a month plan’s goal at the end of its month', () => {
    const vm = makeForm({ localMilestoneData: { ...WEEK_PLAN, period: 'month' }, selectedPeriod: 'month' });
    expect(vm.planTitleGoalData).toEqual({ date: '31-12-2026', period: 'month' });
  });

  it('takes the toolbar’s period for a plan that carries none', () => {
    const vm = makeForm({ localMilestoneData: { ...WEEK_PLAN, period: undefined }, selectedPeriod: 'month' });
    expect(vm.planPeriod).toBe('month');
    expect(vm.periodMismatch).toBe(false);
  });
});

describe('AiGoalPlanForm and the toolbar', () => {
  it('asks a toolbar on day to follow the plan, with the period above the plan’s dates', () => {
    const vm = makeForm();
    adopt(vm);
    expect(vm.$emit).toHaveBeenCalledWith('plan-period', {
      period: 'week', above: vm.planTitlePeriodData,
    });
    expect(vm.planTitlePeriodData.period).toBe('month');
  });

  it('asks for nothing once the toolbar shows the plan’s period, or without a plan', () => {
    [{ selectedPeriod: 'week' }, { localMilestoneData: null }].forEach((props) => {
      const vm = makeForm(props);
      adopt(vm);
      expect(vm.$emit).not.toHaveBeenCalled();
    });
  });

  it('will not save a week plan as a month goal: it says so instead', () => {
    const vm = makeForm({ selectedPeriod: 'month' });
    expect(vm.periodMismatch).toBe(true);
    expect(vm.isValid).toBe(false);
    expect(makeForm({ selectedPeriod: 'week' }).periodMismatch).toBe(false);
  });
});
