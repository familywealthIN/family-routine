/* eslint-env jest */
/**
 * D-07 — push "Complete" (/home/:routineId/complete?src=push) cold-opened on a
 * routine whose window has already closed (06:00 opened at 07:10, 70 minutes
 * past). The ring sends that routine through the late check-in sheet and its
 * price; the link must do the same.
 *
 * The defect — passRoutineItem and tickRoutineItem going out in the same second
 * and the tick being banked for free — was the dispatch racing pass maintenance:
 * the created day carries `passed: false` until the sweep's response lands, and
 * the link was decided on that first, unsettled row. Whichever way the race fell
 * it was wrong: tick too early and the late check-in was free, tick too late and
 * `tickRoutine` forwarded to `redeemRoutine`, debiting points with no sheet and
 * no confirmation. 9e8e2ad holds the dispatch in `routeRowSettled` until the
 * flag agrees with the clock, and `completeFromRoute` then goes to the sheet.
 *
 * `routineFocusDeepLinks.test.js` pins the hold against rows handed in
 * directly, and `routineFocus-D-06-complete-deep-link.test.js` pins the cold
 * open's `wait` path; neither covers a cold open on a PASSED routine, where the
 * flag arrives late and the wrong branch costs points. The last assertion is at
 * the wire: no mutation at all leaves the page before the sheet is confirmed.
 *
 * NOT covered here, deliberately: the server half of the ticket's "Done when"
 * (tickRoutineItem refusing a passed task). Late ticks are documented as allowed
 * and counting, so refusing one server-side is the owner's decision, not this
 * fix's.
 */
// Same stubs as routineFocusDeepLinks.test.js — the page pulls the ui barrels.
jest.mock('vue-radar', () => ({ __esModule: true, default: {} }));
jest.mock('vue-easymde', () => ({ __esModule: true, default: {} }));
jest.mock('@codetrix-studio/capacitor-google-auth', () => ({ GoogleAuth: {} }));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock('../../blob/config', () => ({ gauthOption: {}, graphQLUrl: '' }), { virtual: true });

const moment = require('moment');
const Vue = require('vue');

const RoutineFocus = require('../RoutineFocus.vue').default;
const { saveHomeDay, resetHomeSnapshotMemo } = require('../../utils/homeSnapshot');
const { pendingMutations } = require('../../utils/pendingMutations');
const { releaseEntity } = require('../../utils/cacheGuard');

const { computed, methods } = RoutineFocus;

const ME = 'beta@example.com';
const TODAY = '08-11-2026';
const YESTERDAY = '07-11-2026';
// The repro's clock: 07:10, 70 minutes past Morning movement's 06:00 window —
// well beyond TIMES_UP_TIME, so the routine is a late check-in.
const NOW = new Date(2026, 10, 8, 7, 10, 0);

const task = (over = {}) => ({
  __typename: 'RoutineItem',
  id: 'mm',
  name: 'Morning movement',
  time: '06:00',
  points: 25,
  ticked: false,
  passed: false,
  wait: false,
  redeemed: false,
  passedPoints: 25,
  stimuli: [{
    __typename: 'StimuliItem', name: 'D', splitRate: 25, earned: 0,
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
  'actionRedeemCost',
];
const BOUND = [
  'maybeDispatchRouteAction', 'routeRowSettled', 'awaitRouteSettle', 'completeFromRoute',
  'notifyRouteRefused', 'onRingAction', 'onMiniClick', 'onStartTask', 'blockedBySkip',
  'canAffordRedeem', 'getRedeemCost', 'redeemCostForTask',
];

/**
 * The page at the moment the cue is tapped: the routine query has not answered,
 * so there is no document and no `did` — only the template this device kept
 * from yesterday.
 */
function coldOpen(over = {}) {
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
    $route: { params: { routineId: 'mm', action: 'complete' }, query: { src: 'push' } },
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
    ...over,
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

describe('D-07 cold-opened /complete on a routine whose window has passed', () => {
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
    pendingMutations.remove('routine:mm');
    pendingMutations.remove('redeem:mm');
    releaseEntity('RoutineItem', 'mm');
  });

  it('opens the late check-in sheet with its cost, and never ticks', () => {
    const ctx = coldOpen();

    // 1. The template placeholder: the clock alone already reads the routine
    //    passed, but it has no document to act against.
    expect(ctx.showingPlaceholder).toBe(true);
    ctx.maybeDispatchRouteAction();
    expect(ctx.focusRoutineId).toBe('mm');
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.dispatchedRouteAction).toBe('');

    // 2. The day's document arrives before the pass sweep has swept it — the
    //    row the beta build ticked for free.
    land(ctx, [task()]);
    land(ctx, [task()]);
    expect(ctx.rows[0].passed).toBe(false);
    expect(ctx.rows[0].redeemable).toBe(false);
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.redeemRoutine).not.toHaveBeenCalled();
    expect(ctx.actionSheetOpen).toBe(false);
    expect(ctx.dispatchedRouteAction).toBe('');

    // 3. passRoutineItem's response lands. Now the link acts, the way the ring
    //    does: the sheet, priced, and nothing ticked behind it.
    land(ctx, [task({ passed: true })]);
    land(ctx, [task({ passed: true })]);
    expect(ctx.rows[0].redeemable).toBe(true);
    expect(ctx.actionSheetOpen).toBe(true);
    expect(ctx.actionRedeemCost).toBe(25);
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.redeemRoutine).not.toHaveBeenCalled();

    // The sheet's Start Task is the only way through, and it pays.
    ctx.onStartTask();
    expect(ctx.redeemRoutine).toHaveBeenCalledTimes(1);
    expect(ctx.redeemRoutine.mock.calls[0][0].id).toBe('mm');
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
  });

  it('explains that the window closed when the late check-in is already spent', () => {
    // Redeemed and still unticked (the redeem failed after the debit): a locked
    // miss, which neither ticks nor re-prices.
    const ctx = coldOpen();
    ctx.maybeDispatchRouteAction();
    land(ctx, [task({ passed: true, redeemed: true })]);

    expect(ctx.rows[0].buttonDisabled).toBe(true);
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.redeemRoutine).not.toHaveBeenCalled();
    expect(ctx.actionSheetOpen).toBe(false);
    expect(ctx.$notify).toHaveBeenCalledWith(expect.objectContaining({
      title: "Morning movement can't be ticked now",
      text: 'Its window has closed.',
    }));
  });

  it('explains instead of ticking when the pass sweep never lands', () => {
    const ctx = coldOpen();
    ctx.maybeDispatchRouteAction();
    land(ctx, [task()]);
    jest.advanceTimersByTime(15000);

    expect(ctx.tickRoutine).not.toHaveBeenCalled();
    expect(ctx.$notify).toHaveBeenCalledWith(expect.objectContaining({
      title: "Couldn't open Morning movement",
      type: 'warning',
    }));
    // Consumed: a late sweep does not tick behind the toast.
    land(ctx, [task({ passed: true })]);
    expect(ctx.tickRoutine).not.toHaveBeenCalled();
  });

  /**
   * The ticket's own acceptance, read at the wire rather than at the page's
   * own seams: with the real tick and redeem bound, the whole sequence must put
   * no mutation on it. The free tick showed as tickRoutineItem here; the other
   * side of the race showed as redeemRoutineItem with no sheet.
   */
  it('puts no tickRoutineItem — and no redeem — on the wire', async () => {
    const mutate = jest.fn(() => Promise.resolve({ data: {} }));
    const ctx = coldOpen({
      $apollo: { mutate },
      tickRoutine: null,
      redeemRoutine: null,
      trackTaskEvent: jest.fn(),
      trackButtonClick: jest.fn(),
      trackMutationPerformance: jest.fn(),
      measureFly: jest.fn(),
      clearFly: jest.fn(),
      onRoutineTicked: jest.fn(),
      postChatEvent: jest.fn(),
      fireAgentWhenReady: jest.fn(),
      redeemWhenSettled: jest.fn(),
      ensureRoutineId: jest.fn(() => Promise.resolve(`doc-${TODAY}`)),
      $set: Vue.set,
      $delete: Vue.delete,
    });
    ['tickRoutine', 'redeemRoutine', 'settledTask'].forEach((name) => {
      ctx[name] = methods[name].bind(ctx);
    });

    ctx.maybeDispatchRouteAction();
    land(ctx, [task()]);
    await Promise.resolve();
    land(ctx, [task({ passed: true })]);
    await Promise.resolve();

    expect(mutate).not.toHaveBeenCalled();
    expect(ctx.actionSheetOpen).toBe(true);
  });
});
