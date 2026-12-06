/* eslint-disable global-require */

// D-01: the routine chat's create payload, at the server seam.
//
// `RoutineChatContainer.createItems` sends `period: 'day'`, the routine's
// taskRef, `isMilestone: false` and NO goalRef — it used to copy a sibling's
// ref alongside that `false`, which is the one combination addGoalItem refuses
// ("When goalRef is provided, isMilestone must be true"), so every chat add on
// a routine with a week goal threw while the reply still said "Added". The
// client no longer sends a ref; this pins the other half of the rule: that
// exact payload must be accepted AND linked to the routine's week goal, so a
// chat-created task rolls up like one created through AI Search.

process.env.ENCRYPTION_KEY = 'goal-item-chat-create-test-key';

const mockGoalFind = jest.fn();
const mockGoalFindOne = jest.fn();
const mockGoalFindOneAndUpdate = jest.fn();
const mockGoalUpdateMany = jest.fn();

jest.mock('../schema/GoalSchema', () => {
  const actual = jest.requireActual('../schema/GoalSchema');
  return {
    ...actual,
    GoalModel: {
      find: mockGoalFind,
      findOne: mockGoalFindOne,
      findOneAndUpdate: mockGoalFindOneAndUpdate,
      updateMany: mockGoalUpdateMany,
    },
  };
});

const EMAIL = 'me@example.com';
const CONTEXT = { decodedToken: { email: EMAIL } };
// Week of Sun 04-10-2026 … Sat 10-10-2026; its week Goal doc is Friday 09-10-2026.
const DAY_DATE = '07-10-2026';
const WEEK_DATE = '09-10-2026';

const exec = (value) => ({ exec: () => Promise.resolve(value) });

const item = (overrides = {}) => ({
  _id: 'x', id: 'x', body: 'b', taskRef: '', goalRef: '', isMilestone: false, tags: [], ...overrides,
});
const doc = (date, period, goalItems) => ({ date, period, goalItems });

/** What the chat sends for one task: no goalRef, and `isMilestone: false`. */
const chatArgs = () => ({
  body: 'Draft the beta v2 scope doc',
  period: 'day',
  date: DAY_DATE,
  taskRef: 'task-1',
  isComplete: false,
  isMilestone: false,
});

/** addGoalItem against an existing day doc, so the append path is taken. */
async function addGoalItem(args) {
  mockGoalFindOne
    .mockReturnValueOnce(exec(doc(DAY_DATE, 'day', [item({ goalRef: 'w-1', isMilestone: true })])))
    .mockReturnValueOnce(exec(doc(DAY_DATE, 'day', [item()])));
  const { mutation } = require('./goal');
  return mutation.addGoalItem.resolve(null, args, CONTEXT);
}

/** The goal item addGoalItem appended (the $set's last array entry). */
const appended = () => {
  const { $set } = mockGoalFindOneAndUpdate.mock.calls[0][1];
  return $set.goalItems[$set.goalItems.length - 1];
};

beforeEach(() => {
  mockGoalFind.mockReset();
  mockGoalFindOne.mockReset();
  mockGoalFindOneAndUpdate.mockReset();
  mockGoalUpdateMany.mockReset();
  mockGoalFindOneAndUpdate.mockReturnValue(exec(null));
  mockGoalUpdateMany.mockReturnValue(exec({ modifiedCount: 0 }));
});

describe('addGoalItem with the routine chat\'s payload (D-01)', () => {
  it('links it to the routine week goal, on a routine whose day items already carry a ref', async () => {
    mockGoalFind.mockReturnValue(exec([doc(WEEK_DATE, 'week', [
      item({ _id: 'w-other', taskRef: 'task-2' }),
      item({ _id: 'w-1', taskRef: 'task-1' }),
    ])]));

    await expect(addGoalItem(chatArgs())).resolves.toBeDefined();

    // The ref the client must NOT send is resolved here instead — with the
    // `isMilestone: true` that goes with it, whatever the client passed.
    expect(appended().goalRef).toBe('w-1');
    expect(appended().isMilestone).toBe(true);
  });

  it('still creates the task when the routine has no week goal', async () => {
    mockGoalFind.mockReturnValue(exec([]));

    await expect(addGoalItem(chatArgs())).resolves.toBeDefined();

    expect(appended().body).toBe('Draft the beta v2 scope doc');
    expect(appended().isMilestone).toBe(false);
  });
});
