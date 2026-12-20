/* eslint-env jest */
/**
 * D-06 — push "Complete" (/home/:routineId/complete?src=push) cold-opened on a
 * day this device has NO routine document for, which is how a morning cue
 * arrives: routineDate answers null, `addNewDayRoutine` creates the day, and
 * only then do the sweep's waitRoutineItem responses land.
 *
 * The defect (addRoutine and waitRoutineItem run, no tickRoutineItem, no toast)
 * was fixed by 9e8e2ad, whose message names this exact symptom: the dispatch is
 * now held by `routeRowSettled` until pass/wait maintenance has caught up with
 * the clock. `routineFocusDeepLinks.test.js` pins that hold against rows handed
 * in directly.
 *
 * What nothing pins is the cold open's full three stages, where the ticket's
 * flag flip actually happens. The placeholder is the template with the clock's
 * flags (utils/optimisticDay.js), so at 06:20 it guesses the 06:15 routine OPEN
 * and tickable — then the created document arrives carrying the template's raw
 * `wait: true`, and the row goes BACKWARDS. Acting on either of the first two
 * stages reinstates the whole ticket: the placeholder stage consumes the link
 * before a document exists, and the document stage hands `tickRoutine` a `wait`
 * row it silently refuses. The settle budget must also not be spent on
 * addRoutine's own round trip, which was measured at 12.4s on a cold server.
 */
// Same stubs as routineFocusDeepLinks.test.js — the page pulls the ui barrels.
jest.mock('vue-radar', () => ({ __esModule: true, default: {} }));
jest.mock('vue-easymde', () => ({ __esModule: true, default: {} }));
jest.mock('@codetrix-studio/capacitor-google-auth', () => ({ GoogleAuth: {} }));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock('../../blob/config', () => ({ gauthOption: {}, graphQLUrl: '' }), { virtual: true });

const moment = require('moment');

const RoutineFocus = require('../RoutineFocus.vue').default;
const { saveHomeDay, resetHomeSnapshotMemo } = require('../../utils/homeSnapshot');

const { computed, methods } = RoutineFocus;

const ME = 'beta@example.com';
const TODAY = '08-11-2026';
const YESTERDAY = '07-11-2026';
// The repro's clock: 06:20, five minutes into Jogging's 06:15 window.
const NOW = new Date(2026, 10, 8, 6, 20, 0);

const task = (over = {}) => ({
  __typename: 'RoutineItem',
  id: 'jog',
  name: 'Jogging',
  time: '06:15',
  points: 12,
  ticked: false,
  passed: false,
  wait: false,
  redeemed: false,
  passedPoints: 0,
  stimuli: [{
    __typename: 'StimuliItem', name: 'D', splitRate: 12, earned: 0,
  }],
  ...over,
});
const dayDocument = (date, tasks) => ({
  __typename: 'Routine', id: `doc-${date}`, date, skip: false, tasklist: tasks,
});

const COMPUTED = [
  'isToday', 'isPastDay', 'liveRoutine', 'placeholderRoutine', 'dayRoutine',
  'showingPlaceholder', 'isSkippedDay', 'tasklist', 'canMaintainPassWait',
  'currentRoutineId', 'resolvedFocusId', 'rows', 'focusIndex', 'focusRow',
];
const BOUND = [
  'maybeDispatchRouteAction', 'routeRowSettled', 'awaitRouteSettle', 'completeFromRoute',
  'notifyRouteRefused', 'onRingAction', 'onMiniClick', 'blockedBySkip', 'canAffordRedeem',
  'getRedeemCost',
];

/**
 * The page at the moment the cue is tapped: the routine query has not answered,
 * so there is no document and no `did` — only the template this device kept
 * from yesterday.
 */
function coldOpen() {
  const ctx = {
    userEmail: ME,
    date: TODAY,
    todayDate: TODAY,
    now: moment(NOW),
    routineDate: undefined,
    did: '',
    goalsFirstLoad: false,
    xpBalance: null,
    localTicks: {},
    itemsByTask: {},
    agentLive: false,
    $route: { params: { routineId: 'jog', action: 'complete' }, query: { src: 'push' } },
    $router: { replace: jest.fn(() => Promise.resolve()) },
    $notify: jest.fn(),
    focusRoutineId: '',
    actionSheetOpen: false,
    paywallDrawerOpen: false,
    paywallCost: 0,
    dispatchedRouteAction: '',
    routeSettleKey: '',
    routeSettleExpired: '',
    routeSettleTimer: null,
    tickRoutine: jest.fn(),
    redeemRoutine: jest.fn(),
    onBuildAgent: jest.fn(),
  };
  COMPUTED.forEach((name) => {
    Object.defineProperty(ctx, name, { get: () => computed[name].call(ctx), configurable: true });
  });
  BOUND.forEach((name) => { ctx[name] = methods[name].bind(ctx); });
  return ctx;
}

/** What the rows watcher does when a response lands. */
const land = (ctx, tasks) => {
  Object.assign(ctx, { routineDate: dayDocument(TODAY, tasks), did: `doc-${TODAY}` });
  ctx.maybeDispatchRouteAction();
};

describe('D-06 cold-opened /complete with no routine document for today', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHomeSnapshotMemo();
    // Yesterday's day is what leaves the template behind; today has none.
    saveHomeDay(ME, YESTERDAY, { routineDate: dayDocument(YESTERDAY, [task({ ticked: true })]) });
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('ticks exactly once, after the created day\'s wait flag is swept', () => {
    const ctx = coldOpen();

    // 1. The template placeholder, with the clock's flags: it guesses Jogging
    //    open and tickable, which is exactly what must not be acted on.
    expect(ctx.showingPlaceholder).toBe(true);
    expect(ctx.rows[0].buttonDisabled).toBe(false);
    ctx.maybeDispatchRouteAction();
    expect(ctx.focusRoutineId).toBe('jog');
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    // Not consumed, and no settle timer yet: the created day still gets to act.
    expect(ctx.dispatchedRouteAction).toBe('');
    expect(ctx.routeSettleTimer).toBeNull();

    // 2. addRoutine's document arrives carrying the template's raw `wait`.
    land(ctx, [task({ wait: true })]);
    land(ctx, [task({ wait: true })]);
    expect(ctx.canMaintainPassWait).toBe(true);
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.$notify).not.toHaveBeenCalled();
    expect(ctx.dispatchedRouteAction).toBe('');

    // 3. waitRoutineItem's response clears it, 276ms later in the repro.
    jest.advanceTimersByTime(276);
    land(ctx, [task({ wait: false })]);
    land(ctx, [task({ wait: false })]);

    expect(ctx.tickRoutine).toHaveBeenCalledTimes(1);
    expect(ctx.tickRoutine.mock.calls[0][0].id).toBe('jog');
    // Complete is Start Task: no agent start, and no agent warning on a
    // routine that has none.
    expect(ctx.tickRoutine.mock.calls[0][1]).toEqual({ fireAgent: false });
    expect(ctx.redeemRoutine).not.toHaveBeenCalled();
    expect(ctx.actionSheetOpen).toBe(false);
  });

  it('spends the settle budget on the sweep, not on addRoutine\'s round trip', () => {
    const ctx = coldOpen();
    ctx.maybeDispatchRouteAction();

    // A cold server has taken 12.4s to answer the first open of a day, and the
    // create is a second round trip on top of that.
    jest.advanceTimersByTime(20000);
    ctx.maybeDispatchRouteAction();
    expect(ctx.$notify).not.toHaveBeenCalled();

    land(ctx, [task({ wait: true })]);
    land(ctx, [task({ wait: false })]);
    expect(ctx.tickRoutine).toHaveBeenCalledTimes(1);
    expect(ctx.$notify).not.toHaveBeenCalled();
  });

  it('explains instead of going quiet when the sweep never clears wait', () => {
    const ctx = coldOpen();
    ctx.maybeDispatchRouteAction();
    land(ctx, [task({ wait: true })]);
    jest.advanceTimersByTime(15000);

    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.$notify).toHaveBeenCalledWith(expect.objectContaining({
      title: "Couldn't open Jogging",
      type: 'warning',
    }));
    // Consumed: a late sweep does not tick behind the toast.
    land(ctx, [task({ wait: false })]);
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
  });
});
