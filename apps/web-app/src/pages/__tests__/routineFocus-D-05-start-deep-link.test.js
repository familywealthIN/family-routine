/* eslint-env jest */
/**
 * D-05 — push "Start agent" (/home/:routineId/start?src=push) on a routine with
 * an agent and no goal item for the day.
 *
 * The defect (tick the routine, then "This task's goal item hasn't saved yet")
 * was fixed by 9e8e2ad: `startFromRoute` opens the Start sheet, where the item
 * is typed, and ticks nothing. `routineFocusDeepLinks.test.js` pins that branch
 * against the server's day.
 *
 * What it does not pin is the link's COLD open, which is how the cue arrives:
 * the placeholder draws first, and `homeGoals` falls back to the last goals this
 * device saw (RoutineFocus.vue:1317), so a guessed day can carry an item that
 * today does not have. Deciding Start off those rows ticks a guessed routine and
 * then waits for an item nothing is creating — the reported symptom, through the
 * one branch no `/start` test covers.
 */
// Same stubs as routineFocusDeepLinks.test.js — the page pulls the ui barrels.
jest.mock('vue-radar', () => ({ __esModule: true, default: {} }));
jest.mock('vue-easymde', () => ({ __esModule: true, default: {} }));
jest.mock('@codetrix-studio/capacitor-google-auth', () => ({ GoogleAuth: {} }));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock('../../blob/config', () => ({ gauthOption: {}, graphQLUrl: '' }), { virtual: true });

const moment = require('moment');

const RoutineFocus = require('../RoutineFocus.vue').default;
const { buildRoutineRows } = require('../../utils/routineFocusModel');

const { methods } = RoutineFocus;

// 06:24 on the day of the repro: the routine's 06:30 window is open.
const NOW = new Date(2026, 10, 8, 6, 24, 0);

const routine = (over = {}) => ({
  id: 'r1',
  name: 'Wake Up',
  time: '06:30',
  points: 16,
  ticked: false,
  passed: false,
  wait: false,
  redeemed: false,
  stimuli: [{ name: 'D', splitRate: 16, earned: 0 }],
  ...over,
});

const rowsFor = (tasklist, itemsByTask = {}) => buildRoutineRows(tasklist, {
  now: moment(), itemsByTask, isToday: true, isPastDay: false,
});

const vmFor = ({ itemsByTask = {}, over = {} } = {}) => {
  const vm = {
    $route: { params: { routineId: 'r1', action: 'start' }, query: { src: 'push' } },
    $router: { replace: jest.fn(() => Promise.resolve()) },
    $notify: jest.fn(),
    $agent: { fireStartEventIfPresent: jest.fn() },
    rows: rowsFor([routine()], itemsByTask),
    showingPlaceholder: false,
    canMaintainPassWait: true,
    goalsFirstLoad: false,
    isSkippedDay: false,
    xpBalance: null,
    date: '08-11-2026',
    dispatchedRouteAction: '',
    routeSettleKey: '',
    routeSettleExpired: '',
    routeSettleTimer: null,
    focusRoutineId: '',
    actionSheetOpen: false,
    paywallDrawerOpen: false,
    paywallCost: 0,
    tickRoutine: jest.fn(),
    redeemRoutine: jest.fn(),
    onBuildAgent: jest.fn(),
    onMiniClick: jest.fn(),
    findFirstGoalIdForRoutine: jest.fn(() => 'g1'),
    refuseAgentWithoutPoints: jest.fn(() => false),
    ...over,
  };
  [
    'maybeDispatchRouteAction', 'routeRowSettled', 'awaitRouteSettle', 'completeFromRoute',
    'startFromRoute', 'notifyRouteRefused', 'onRingAction', 'onStartAgent', 'blockedBySkip',
    'canAffordRedeem', 'getRedeemCost',
  ].forEach((name) => { vm[name] = methods[name].bind(vm); });
  Object.defineProperty(vm, 'focusRow', {
    get() { return this.rows.find((r) => r.id === this.focusRoutineId) || null; },
  });
  return vm;
};

/** What the rows watcher does when the server's day lands. */
const land = (vm, itemsByTask) => {
  Object.assign(vm, { rows: rowsFor([routine()], itemsByTask), showingPlaceholder: false });
  vm.maybeDispatchRouteAction();
};

describe('D-05 cold-opened /start on a routine with no goal item', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('never decides Start off the placeholder, however open its guessed items look', () => {
    // The last goals this device saw, replayed under the guessed day.
    const vm = vmFor({
      itemsByTask: { r1: [{ id: 'g-yesterday', taskRef: 'r1', isComplete: false }] },
      over: { showingPlaceholder: true },
    });
    vm.maybeDispatchRouteAction();

    expect(vm.focusRoutineId).toBe('r1');
    expect(vm.tickRoutine).not.toHaveBeenCalled();
    expect(vm.$agent.fireStartEventIfPresent).not.toHaveBeenCalled();
    expect(vm.actionSheetOpen).toBe(false);
    // Not consumed: the server's day still gets to act on this link.
    expect(vm.dispatchedRouteAction).toBe('');

    // Today has no item for the routine, so the sheet opens and nothing ticks.
    land(vm, {});
    expect(vm.actionSheetOpen).toBe(true);
    expect(vm.tickRoutine).not.toHaveBeenCalled();
    expect(vm.redeemRoutine).not.toHaveBeenCalled();
    expect(vm.$agent.fireStartEventIfPresent).not.toHaveBeenCalled();
  });

  it('says the day is still updating when the goal items never load, and ticks nothing', () => {
    const vm = vmFor({ over: { goalsFirstLoad: true } });
    vm.maybeDispatchRouteAction();
    jest.advanceTimersByTime(15000);

    expect(vm.tickRoutine).not.toHaveBeenCalled();
    expect(vm.$agent.fireStartEventIfPresent).not.toHaveBeenCalled();
    expect(vm.$notify).toHaveBeenCalledWith(expect.objectContaining({
      title: "Couldn't open Wake Up",
      type: 'warning',
    }));
    // Consumed: a late landing does not start behind the toast.
    land(vm, { r1: [{ id: 'g1', taskRef: 'r1', isComplete: false }] });
    expect(vm.tickRoutine).not.toHaveBeenCalled();
  });
});
