/* eslint-disable global-require */

// An agent says it is done by writing its goal item: the Description
// (contribution) for its start event, the Reward for its end event. Every
// mutation that writes one of those has to pass it on to the agent's run
// (utils/agentRunWrites.js; the rules are tested in agentRunFlow.test.js).

process.env.ENCRYPTION_KEY = 'goal-agent-signal-test-key';

const mockFindOne = jest.fn();
const mockFindOneAndUpdate = jest.fn();
const mockSignal = jest.fn(() => Promise.resolve());

jest.mock('../schema/GoalSchema', () => ({
  ...jest.requireActual('../schema/GoalSchema'),
  GoalModel: { findOne: mockFindOne, findOneAndUpdate: mockFindOneAndUpdate },
}));
jest.mock('../utils/agentRunWrites', () => ({ signalAgentDelivery: mockSignal }));

const EMAIL = 'me@example.com';
const CONTEXT = { decodedToken: { email: EMAIL } };
const ITEM = {
  id: 'g1', body: 'Write the log', taskRef: 'sw', contribution: 'Old notes', reward: '',
};

const exec = (value) => ({ exec: () => Promise.resolve(value) });
const goalWith = (item) => ({
  id: 'goal', date: '11-11-2026', period: 'day', goalItems: [item],
});

const write = async (name, args) => {
  const { mutation } = require('./goal');
  const saved = { ...ITEM, ...args };
  mockFindOne.mockReturnValue(exec(goalWith(ITEM)));
  mockFindOneAndUpdate.mockImplementation(() => {
    mockFindOne.mockReturnValue(exec(goalWith(saved)));
    return exec(goalWith(saved));
  });
  const result = await mutation[name].resolve(null, {
    id: 'g1', date: '11-11-2026', period: 'day', ...args,
  }, CONTEXT);
  return { result, saved };
};

beforeEach(() => jest.clearAllMocks());

describe('what an agent writes on its goal item', () => {
  it.each([
    ['updateGoalItemContribution', 'contribution'],
    ['updateGoalItemReward', 'reward'],
  ])('%s passes the %s on', async (name, field) => {
    const { result, saved } = await write(name, { [field]: 'From the agent' });
    expect(result).toEqual(saved);
    expect(mockSignal).toHaveBeenCalledTimes(1);
    const [context, written] = mockSignal.mock.calls[0];
    expect(context).toBe(CONTEXT);
    expect(written).toMatchObject({ email: EMAIL, item: saved, field });
    expect(written.goal).toMatchObject({ date: '11-11-2026', period: 'day' });
  });

  it('updateGoalItem passes on only what changed', async () => {
    await write('updateGoalItem', { body: 'Write the log', contribution: 'Old notes', reward: '<p>Done</p>' });
    expect(mockSignal.mock.calls.map(([, { field }]) => field)).toEqual(['reward']);

    mockSignal.mockClear();
    await write('updateGoalItem', { body: 'Another title', contribution: 'Old notes', reward: '' });
    expect(mockSignal).not.toHaveBeenCalled();
  });
});
