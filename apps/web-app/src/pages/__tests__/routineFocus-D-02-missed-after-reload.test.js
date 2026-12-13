/* eslint-env jest */
/**
 * D-02 — a chat `skip_task` on a checklist item, then a RELOAD.
 *
 * The defect (the pill said "marked missed for today", and after a reload the
 * row was a plain open checkbox and the goal sheet read "Open") was fixed by
 * 4671650: `resolveDisplayStatus` keeps `missed` whatever the tick says,
 * `isMissed` is the one check, and both surfaces render off it —
 * `RoutineFocusCard.vue:208` draws the Missed pill, `GoalItemSheet.vue:473`
 * returns the `missed` status key. Those two renderings are pinned where they
 * live (RoutineFocusCard.test.js, GoalItemSheet.test.js) against items handed
 * a `status` directly.
 *
 * What nothing covers is the half the ticket's repro actually turns on: the
 * reload. `markGoalItemMissed` writes `status` and nothing else
 * (resolvers/goal.js:2216 — `isComplete` is deliberately untouched), so after a
 * reload the missed state exists ONLY as that field travelling from
 * `optimizedDailyGoals` through the page's row projection into the card and the
 * sheet. Drop `status` from the query's `goalItems` selection, or build the
 * checklist rows from a field list instead of a spread, and every surface falls
 * back to a plain open task again — the whole ticket — with both organism
 * suites green. This pins that chain end to end, from the reload payload to the
 * rendered pill.
 */
// Same stubs as the other RoutineFocus page tests — the page pulls the ui
// barrels, which transitively import raw .vue files from node_modules.
jest.mock('vue-radar', () => ({ __esModule: true, default: {} }));
jest.mock('vue-easymde', () => ({ __esModule: true, default: {} }));
jest.mock('@codetrix-studio/capacitor-google-auth', () => ({ GoogleAuth: {} }));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock('../../blob/config', () => ({ gauthOption: {}, graphQLUrl: '' }), { virtual: true });

const Vue = require('vue');
const moment = require('moment');

// eslint-disable-next-line import/no-extraneous-dependencies
const RoutineFocusCard = require('@routine-notes/ui/organisms/RoutineFocusCard/RoutineFocusCard.vue').default;
// eslint-disable-next-line import/no-extraneous-dependencies
const GoalItemSheet = require('@routine-notes/ui/organisms/GoalItemSheet/GoalItemSheet.vue').default;
// eslint-disable-next-line import/no-extraneous-dependencies
const { isMissed } = require('@routine-notes/ui/utils/taskStatus');

const RoutineFocus = require('../RoutineFocus.vue').default;
const { DAILY_GOALS_QUERY } = require('../../composables/graphql/queries');

const { computed, methods } = RoutineFocus;

Vue.config.productionTip = false;
Vue.config.devtools = false;

const DATE = '04-11-2026';

// The repro's routine and its checklist, as a reload reads them back: the
// skipped item carries `status: 'missed'` and is still open, exactly what
// markGoalItemMissed leaves behind.
const TASK = {
  id: 'sw',
  name: 'Start Work',
  time: '09:00',
  points: 12,
  ticked: true,
  passed: false,
  wait: false,
  redeemed: false,
  stimuli: [{ name: 'G', splitRate: 12, earned: 12 }],
};

const SKIPPED = {
  id: '6aded51c7dc0c8972c6c6778',
  body: 'Reply to the beta testers thread',
  isComplete: false,
  status: 'missed',
  taskRef: 'sw',
  contribution: '',
  reward: '',
  tags: [],
  subTasks: [],
};

const OPEN = {
  id: 'g2',
  body: 'Triage beta tickets',
  isComplete: false,
  status: 'todo',
  taskRef: 'sw',
  contribution: '',
  reward: '',
  tags: [],
  subTasks: [],
};

const GOALS = [{
  id: 'day-doc', date: DATE, period: 'day', goalItems: [SKIPPED, OPEN],
}];

/** The page after a reload on the repro's day, through its own projections. */
const pageFor = (goals = GOALS) => {
  const ctx = {
    userEmail: 'me@example.com',
    date: DATE,
    goalsDate: DATE,
    goals,
    localTicks: {},
    dayRoutine: { id: 'day', date: DATE, tasklist: [TASK] },
    now: moment(`${DATE} 11:00`, 'DD-MM-YYYY HH:mm'),
    isToday: true,
    isPastDay: false,
    focusRoutineId: '',
    currentRoutineId: 'sw',
    openGoalItemId: SKIPPED.id,
    $agent: { getByTaskRef: () => null },
  };
  ctx.decorateItem = (item) => methods.decorateItem.call(ctx, item);
  ctx.isAgentTargetItem = (item) => methods.isAgentTargetItem.call(ctx, item);
  ctx.tasklist = computed.tasklist.call(ctx);
  ctx.homeGoals = computed.homeGoals.call(ctx);
  ctx.dayGoalItems = computed.dayGoalItems.call(ctx);
  ctx.itemsByTask = computed.itemsByTask.call(ctx);
  ctx.rows = computed.rows.call(ctx);
  ctx.resolvedFocusId = computed.resolvedFocusId.call(ctx);
  ctx.focusIndex = computed.focusIndex.call(ctx);
  ctx.focusRow = computed.focusRow.call(ctx);
  ctx.focusItems = computed.focusItems.call(ctx);
  ctx.openGoalItem = computed.openGoalItem.call(ctx);
  return ctx;
};

const cardFor = (items) => {
  const vm = new Vue({
    render: (h) => h(RoutineFocusCard, {
      props: {
        routine: { ...TASK, isCurrent: true, buttonGlyph: 'check' },
        endTime: '12:30',
        statusLabel: 'In progress',
        statusColor: '#FF9800',
        leftLabel: '1h 30m left',
        items,
        doneCount: 0,
        totalCount: items.length,
        // The phone shell the ticket was filed against (412px, < 600).
        variant: 'phone',
      },
    }),
  }).$mount();
  return vm.$el;
};

const rowsOf = (el) => el.querySelectorAll('.rn-focus-card__row');
const pillOf = (row) => row.querySelector('[data-testid="checklist-missed"]');
const textOf = (row) => row.querySelector('.rn-focus-card__row-text');
const boxOf = (row) => row.querySelector('.rn-focus-card__box');

// The sheet's own status derivation, over the item the page hands it. What that
// key renders as is GoalItemSheet.test.js's.
const sheetStatus = (item) => ({
  key: GoalItemSheet.computed.statusKey.call({ item }),
  label: GoalItemSheet.computed.statusLabel.call({
    item, statusKey: GoalItemSheet.computed.statusKey.call({ item }),
  }),
});

describe('D-02 — the reload read carries the miss', () => {
  // `status` is the only field the miss exists in: without it in the selection
  // every surface reads `undefined` and draws an ordinary open task.
  it('asks optimizedDailyGoals for each goal item’s status', () => {
    const operation = DAILY_GOALS_QUERY.definitions[0];
    const field = (node, name) => (node.selectionSet ? node.selectionSet.selections : [])
      .find((selection) => selection.name && selection.name.value === name);
    const goalItems = field(field(operation, 'optimizedDailyGoals'), 'goalItems');

    expect(goalItems.selectionSet.selections.map((selection) => selection.name.value))
      .toEqual(expect.arrayContaining(['status', 'isComplete']));
  });

  it('keeps the status on the checklist rows it projects', () => {
    const page = pageFor();
    const [skipped, open] = page.focusItems;

    expect(skipped.id).toBe(SKIPPED.id);
    expect(skipped.status).toBe('missed');
    expect(skipped.isComplete).toBe(false);
    expect(isMissed(skipped)).toBe(true);
    expect(isMissed(open)).toBe(false);
  });

  it('keeps the status on the item it opens the goal sheet with', () => {
    const page = pageFor();

    expect(page.openGoalItem.status).toBe('missed');
    expect(isMissed(page.openGoalItem)).toBe(true);
  });
});

describe('D-02 — what the reloaded day renders', () => {
  it('reads the row as missed, still open and still tickable', () => {
    const [skipped] = rowsOf(cardFor(pageFor().focusItems));

    expect(pillOf(skipped).textContent.trim()).toBe('Missed');
    expect(textOf(skipped).style.color).toBe('rgba(0, 0, 0, 0.45)');
    // A miss is not a tick: the box stays open, because a late tick counts.
    expect(boxOf(skipped).textContent.trim()).toBe('check_box_outline_blank');
    expect(textOf(skipped).style.textDecoration).toBe('none');
  });

  it('reads the goal sheet status as Missed', () => {
    expect(sheetStatus(pageFor().openGoalItem)).toEqual({ key: 'missed', label: 'Missed' });
  });

  it('leaves an item the chat never skipped exactly as before', () => {
    const [, open] = rowsOf(cardFor(pageFor().focusItems));

    expect(pillOf(open)).toBeNull();
    expect(textOf(open).style.color).toBe('rgba(0, 0, 0, 0.87)');
    expect(sheetStatus({ ...OPEN })).toEqual({ key: 'open', label: 'Open' });
  });
});
