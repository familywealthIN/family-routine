/* eslint-env jest */
/**
 * Saving a plan writes its parent goal, then the entries under it in one go.
 * When that one write fails, the entries are saved one by one, and must end up
 * on the same dates: they used to be dated by the plan's period instead of
 * their own, which put all seven days of a week plan on its Friday.
 */
jest.mock('vue-radar', () => ({ __esModule: true, default: {} }));

const Container = require('../AiGoalPlanFormContainer.vue').default;

const { handleSaveGoals } = Container.methods;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const save = async (period, dates, mutate) => {
  const vm = {
    selectedTaskRef: 'sw',
    selectedPeriod: 'day',
    promptTags: [],
    saving: false,
    $emit: jest.fn(),
    $goals: { addGoalItem: jest.fn(() => Promise.resolve({ id: 'parent' })) },
    $apollo: { mutate, provider: { defaultClient: {} } },
  };
  await handleSaveGoals.call(vm, {
    milestoneData: {
      period,
      title: 'Plan',
      description: 'Why',
      entries: dates.map((date) => ({ date, title: `On ${date}`, description: '' })),
    },
    planTitleGoalData: { date: '01-01-2027', period },
  });
  await flush();
  const placed = ({ date, period: own, goalRef }) => ({ date, period: own, goalRef });
  return {
    together: mutate.mock.calls[0][0].variables.goalItems.map(placed),
    oneByOne: vm.$goals.addGoalItem.mock.calls.slice(1).map(([item]) => placed(item)),
  };
};

describe('AiGoalPlanFormContainer, when the entries cannot be saved together', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['week', ['28-12-2026', '29-12-2026', '30-12-2026'], 'day', ['28-12-2026', '29-12-2026', '30-12-2026']],
    ['month', ['04-01-2027', '11-01-2027'], 'week', ['08-01-2027', '15-01-2027']],
    ['year', ['01-01-2027', '01-02-2027'], 'month', ['31-01-2027', '28-02-2027']],
  ])('puts the entries of a %s plan where they belong', async (period, dates, own, expected) => {
    const { together, oneByOne } = await save(period, dates, jest.fn(() => Promise.reject(new Error('offline'))));

    expect(together).toEqual(expected.map((date) => ({ date, period: own, goalRef: 'parent' })));
    expect(oneByOne).toEqual(together);
  });
});
