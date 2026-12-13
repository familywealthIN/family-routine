/* eslint-disable global-require */

// D-03: the end-of-goal recap said nothing was late or skipped and the week
// ended with one milestone. `utils/chatWeek` is the half that was repaired
// (d13fb4e) and chatWeek.test.js pins its text. This is the other half: the
// resolver that feeds it. `loadWeek` decides which dates are read and hands the
// digest `weekDates` + `periodGoals`; drop any of those and the digest quietly
// loses today, or falls back to a bare "(open)" with no milestone tally, with
// every chatWeek test still green. The fixture is the beta run's own Day 7:
// three items ticked on later days, one marked missed through the chat, and the
// week goal at 15 / 16.

process.env.ENCRYPTION_KEY = 'routine-chat-week-digest-test-key';

const mockRoutineFind = jest.fn();
const mockGoalFind = jest.fn();
const mockChatWithRoutine = jest.fn();

jest.mock('../schema/RoutineChatSchema', () => {
  const actual = jest.requireActual('../schema/RoutineChatSchema');
  // Saving is not what this covers; routineChatRevise.test.js owns the cipher.
  function Message(doc) {
    Object.assign(this, doc, { _id: `msg-${Message.saved.length + 1}` });
  }
  Message.saved = [];
  Message.prototype.save = function save() {
    Message.saved.push(this);
    return Promise.resolve(this);
  };
  Message.find = () => ({
    sort: () => ({ limit: () => ({ exec: () => Promise.resolve([]) }) }),
  });
  return { ...actual, RoutineChatMessageModel: Message, decryptSaved: (doc) => doc };
});

jest.mock('../schema/RoutineSchema', () => {
  const actual = jest.requireActual('../schema/RoutineSchema');
  return { ...actual, RoutineModel: { find: mockRoutineFind } };
});

jest.mock('../schema/GoalSchema', () => {
  const actual = jest.requireActual('../schema/GoalSchema');
  return { ...actual, GoalModel: { find: mockGoalFind } };
});

jest.mock('../utils/chatApi', () => {
  const actual = jest.requireActual('../utils/chatApi');
  return { ...actual, chatWithRoutine: mockChatWithRoutine };
});

const EMAIL = 'me@example.com';
const CONTEXT = { decodedToken: { email: EMAIL } };
const TASK_REF = 'r1';
// Sat 7 Nov 2026 is the last day of the week goal; its own week is Sun 1 Nov … Sat 7 Nov.
const DAY_7 = '07-11-2026';
const WEEK = ['01-11-2026', '02-11-2026', '03-11-2026', '04-11-2026', '05-11-2026', '06-11-2026', '07-11-2026'];

const exec = (value) => ({ exec: () => Promise.resolve(value) });

const item = (body, isComplete, status = isComplete ? 'done' : 'todo') => ({
  taskRef: TASK_REF, goalRef: 'wk1', body, isComplete, status,
});

const routines = WEEK.concat(['29-10-2026', '30-10-2026', '31-10-2026'])
  .map((date) => ({ date, tasklist: [{ _id: TASK_REF, ticked: true }] }));

const dayGoals = [
  { date: '01-11-2026', period: 'day', goalItems: [item('Plan the triage', true), item('List the open bugs', true)] },
  {
    date: '02-11-2026',
    period: 'day',
    goalItems: [item('Draft triage summary', true, 'missed'), item('Sort the crashes', true)],
  },
  {
    date: '03-11-2026',
    period: 'day',
    goalItems: [item('Write the crash fix notes', true, 'missed'), item('Fix the crash', true)],
  },
  {
    date: '04-11-2026',
    period: 'day',
    goalItems: [
      item('Stabilization triage', true, 'missed'),
      // Marked missed through the chat (markGoalItemMissed): never ticked.
      item('Reply to the beta testers thread', false, 'missed'),
    ],
  },
  { date: '05-11-2026', period: 'day', goalItems: [item('Cut the RC', true), item('Smoke-test the RC', true)] },
  {
    date: '06-11-2026',
    period: 'day',
    goalItems: [item('Write the changelog', true), item('Freeze the branch', true)],
  },
  {
    date: DAY_7,
    period: 'day',
    goalItems: [
      item('Publish Release Notes & Beta Close', true), item('Tag the 1.2.4 build', true),
      item('Publish the release notes', true), item('Post the announcement', true),
    ],
  },
];

const periodGoals = [{
  period: 'week',
  date: '06-11-2026',
  goalItems: [{
    _id: 'wk1', taskRef: TASK_REF, body: 'Close out 1.2.4 Beta Release', isComplete: true,
  }],
}];

/** The day-goal read's date list, as `loadWeek` asked for it. */
const dayGoalDates = () => {
  const [criteria] = mockGoalFind.mock.calls.find(([c]) => c.period === 'day');
  return criteria.date.$in;
};

async function ask(date = DAY_7) {
  const { mutation } = require('./routineChat');
  await mutation.sendRoutineChat.resolve(
    null,
    {
      date,
      taskRef: TASK_REF,
      text: 'Be precise: which items did I finish late, which did I skip,'
        + ' and how many milestones did the week goal end with?',
      context: { routineName: 'Beta close', items: [] },
    },
    CONTEXT,
  );
  return mockChatWithRoutine.mock.calls[0][0].context.week;
}

beforeEach(() => {
  jest.resetModules();
  mockRoutineFind.mockReset();
  mockGoalFind.mockReset();
  mockChatWithRoutine.mockReset();

  mockRoutineFind.mockImplementation(({ date }) => ({
    lean: () => exec(routines.filter((r) => date.$in.includes(r.date))),
  }));
  mockGoalFind.mockImplementation((criteria) => (criteria.period === 'day'
    ? exec(dayGoals.filter((g) => criteria.date.$in.includes(g.date)))
    : exec(periodGoals)));
  mockChatWithRoutine.mockResolvedValue({
    reply: 'ok', intent: 'chat', tasks: [], suggestions: [],
  });
});

describe("the week the chat is given on a week goal's last day", () => {
  it('reads today as well as the six days before it', async () => {
    await ask();

    expect(mockRoutineFind.mock.calls[0][0].date.$in).toContain(DAY_7);
    expect(dayGoalDates()).toContain(DAY_7);
  });

  it('names the items ticked late and the item never ticked', async () => {
    const week = await ask();

    expect(week).toContain('Missed, ticked late: Stabilization triage (Wed 4 Nov),'
      + ' Write the crash fix notes (Tue 3 Nov), Draft triage summary (Mon 2 Nov).');
    expect(week).toContain('Missed, not ticked: Reply to the beta testers thread (Wed 4 Nov).');
  });

  it("carries today's checklist, so the final items are in the recap", async () => {
    expect(await ask()).toContain('- Today, Sat 7 Nov: done on time'
      + ' · Publish Release Notes & Beta Close (done), Tag the 1.2.4 build (done),'
      + ' Publish the release notes (done), Post the announcement (done)');
  });

  it("states the week goal's milestone tally, not just open or done", async () => {
    expect(await ask()).toContain('This routine feeds: week goal "Close out 1.2.4 Beta Release"'
      + ' (15 of 16 milestones, done).');
  });

  // The week goal's milestones sit on its own Sun..Sat, which runs past today
  // mid-week; reading only the last seven days would undercount the tally.
  it("reads the week goal's later days mid-week", async () => {
    const week = await ask('04-11-2026');

    expect(dayGoalDates()).toEqual(expect.arrayContaining(['05-11-2026', '06-11-2026', DAY_7]));
    expect(week).toContain('(15 of 16 milestones, done)');
  });
});
