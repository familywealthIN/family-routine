/* eslint-env jest */
/**
 * D-09 — push "Complete" (/home/:routineId/complete?src=push) on a 0-point
 * routine that has NO agent.
 *
 * The defect (the tick arrived with the agent-points refusal beside it: "This
 * routine is worth 0 points · An agent here could never finish…") was fixed by
 * 9e8e2ad: `completeFromRoute` (RoutineFocus.vue:2979) passes `fireAgent: false`,
 * so `onRoutineTicked`'s gate (:2268) never reaches the start path, whose first
 * act is still `refuseAgentWithoutPoints` (:2531). On develop that gate calls
 * `startAgentAndAnnounce` (:2563, added by D-08's fix), which wraps
 * `fireAgentWhenReady` (:2530) — both are bound below so the real guard chain is
 * what runs, whichever of the two the gate names.
 *
 * What `routineFocusDeepLinks.test.js` and the D-05/D-06 files pin is the option
 * object handed to a STUBBED `tickRoutine`; all three stub the guard itself
 * (`refuseAgentWithoutPoints: jest.fn(() => false)`), so none of them can see the
 * warning. These run the real tick, the real gate and the real guard against a
 * routine whose points are 0 and whose agent does not exist — the ticket's own
 * preconditions — so the toast cannot come back through either branch Complete
 * takes: the open routine's tick, or the passed routine's late check-in sheet
 * (`onRingAction`, which also owns a direct call to the guard at :1943).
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

// 07:10 on the day of the repro: the 07:00 routine's window is open.
const NOW = new Date(2026, 10, 9, 7, 10, 0);

// The repro's routine: "Review payment", 0 points (legacy data the server
// grandfathers) and no agent of any kind.
const routine = (over = {}) => ({
  id: 'rev',
  name: 'Review payment',
  time: '07:00',
  points: 0,
  ticked: false,
  passed: false,
  wait: false,
  redeemed: false,
  passedPoints: 0,
  stimuli: [{ name: 'D', splitRate: 0, earned: 0 }],
  ...over,
});

const rowsFor = (tasklist) => buildRoutineRows(tasklist, {
  now: moment(), itemsByTask: {}, isToday: true, isPastDay: false,
});

const GUARD_TITLE = 'This routine is worth 0 points';

const vmFor = (tasklist) => {
  const vm = {
    $route: { params: { routineId: 'rev', action: 'complete' }, query: { src: 'push' } },
    $router: { replace: jest.fn(() => Promise.resolve()) },
    $notify: jest.fn(),
    // No agent for this routine, on this device or the server.
    $agent: { getByTaskRef: jest.fn(() => null), fireStartEventIfPresent: jest.fn() },
    tasklist,
    rows: rowsFor(tasklist),
    showingPlaceholder: false,
    canMaintainPassWait: true,
    goalsFirstLoad: false,
    isSkippedDay: false,
    xpBalance: null,
    date: '09-11-2026',
    did: 'doc-09-11-2026',
    localTicks: {},
    dispatchedRouteAction: '',
    routeSettleKey: '',
    routeSettleExpired: '',
    routeSettleTimer: null,
    focusRoutineId: '',
    actionSheetOpen: false,
    paywallDrawerOpen: false,
    paywallCost: 0,
    trackTaskEvent: jest.fn(),
    trackMutationPerformance: jest.fn(),
    measureFly: jest.fn(),
    clearFly: jest.fn(),
    notifyGeneric: jest.fn(),
    postChatEvent: jest.fn(),
    ensureRoutineId: jest.fn(() => Promise.resolve('doc-09-11-2026')),
    findFirstGoalIdForRoutine: jest.fn(() => 'g1'),
    redeemRoutine: jest.fn(),
    onBuildAgent: jest.fn(),
    onMiniClick: jest.fn(),
    $apollo: {
      mutate: jest.fn(() => Promise.resolve({
        data: {
          tickRoutineItem: {
            id: 'doc-09-11-2026',
            // A 0-point routine credits nothing, so the stimuli come back as
            // they went out.
            tasklist: [{ id: 'rev', stimuli: [{ name: 'D', splitRate: 0, earned: 0 }] }],
          },
        },
      })),
    },
  };
  // The tick, the agent gate and the guard are all real here — that is the point.
  [
    'maybeDispatchRouteAction', 'routeRowSettled', 'awaitRouteSettle', 'completeFromRoute',
    'notifyRouteRefused', 'onRingAction', 'blockedBySkip', 'canAffordRedeem', 'getRedeemCost',
    'tickRoutine', 'onRoutineTicked', 'startAgentAndAnnounce', 'fireAgentWhenReady',
    'refuseAgentWithoutPoints',
  ].forEach((name) => { vm[name] = methods[name].bind(vm); });
  Object.defineProperty(vm, 'focusRow', {
    get() { return this.rows.find((r) => r.id === this.focusRoutineId) || null; },
  });
  return vm;
};

/** Every toast the page raised, by title. */
const titles = (vm) => vm.$notify.mock.calls.map(([arg]) => arg.title);

describe('D-09 cold-opened /complete on a 0-point routine with no agent', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('ticks with fireAgent false and raises only the done toast', async () => {
    const vm = vmFor([routine()]);
    vm.maybeDispatchRouteAction();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(vm.$apollo.mutate).toHaveBeenCalledTimes(1);
    expect(vm.$apollo.mutate.mock.calls[0][0].variables).toEqual({
      id: 'doc-09-11-2026', taskId: 'rev', ticked: true,
    });
    expect(titles(vm)).toEqual(['Review payment done']);
    expect(titles(vm)).not.toContain(GUARD_TITLE);
    expect(vm.$agent.fireStartEventIfPresent).not.toHaveBeenCalled();
  });

  /**
   * The fixture must be able to produce the ticket's toast, or the assertion
   * above proves nothing: with the gate open (what Complete did before 9e8e2ad,
   * when it let `fireAgent` default to true) this same routine refuses.
   */
  it('would warn if the agent gate were opened on it', () => {
    const vm = vmFor([routine()]);
    vm.onRoutineTicked(routine(), { fireAgent: true, agentImplicit: true, credited: [] });

    expect(titles(vm)).toContain(GUARD_TITLE);
  });

  // The other branch Complete takes: a passed routine goes to the ring's own
  // entry point, which holds a second call to the guard.
  it('opens the late check-in sheet on a passed routine without warning about points', () => {
    const vm = vmFor([routine({ passed: true })]);
    vm.maybeDispatchRouteAction();

    expect(vm.focusRow.redeemable).toBe(true);
    expect(vm.actionSheetOpen).toBe(true);
    expect(vm.$apollo.mutate).not.toHaveBeenCalled();
    expect(vm.redeemRoutine).not.toHaveBeenCalled();
    expect(titles(vm)).not.toContain(GUARD_TITLE);
    expect(vm.$agent.fireStartEventIfPresent).not.toHaveBeenCalled();
  });
});
