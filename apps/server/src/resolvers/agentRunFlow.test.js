/* eslint-disable global-require, no-underscore-dangle */
/**
 * An agent's run as the server sees it: opened and closed by devices, moved on
 * by what the agent writes to the goal item. One agent in a store small enough
 * to check the filters for real, because two of these rules ARE the filters
 * (one device sends the end event; nothing is decided on a state just replaced).
 */
process.env.ENCRYPTION_KEY = 'agent-run-flow-test-key';
process.env.NODE_ENV = 'production';

const mockStore = { agents: [], onRead: null };

jest.mock('../schema/AgentSchema', () => {
  const { GraphQLString, GraphQLObjectType, GraphQLInputObjectType } = require('graphql');

  const at = (doc, path) => path.split('.').reduce((o, key) => (o === null || o === undefined ? null : o[key]), doc);
  const same = (a, b) => (a instanceof Date || b instanceof Date ? Number(a) === Number(b) : (a || null) === (b || null));
  const matches = (doc, filter) => Object.entries(filter).every(([path, want]) => {
    if (path === '$or') return want.some((one) => matches(doc, one));
    if (want && want.$in) return want.$in.includes(at(doc, path));
    return same(at(doc, path), want);
  });
  const copy = (doc) => (doc ? { ...doc, run: doc.run ? { ...doc.run } : null } : null);
  const later = (read) => ({
    exec: async () => {
      const value = read();
      if (mockStore.onRead) mockStore.onRead();
      return value;
    },
  });

  const AgentModel = {
    find: (filter) => later(() => mockStore.agents.filter((doc) => matches(doc, filter)).map(copy)),
    findOne: (filter) => later(() => copy(mockStore.agents.find((doc) => matches(doc, filter)))),
    findOneAndUpdate: (filter, { $set = {}, $inc = {} }) => ({
      exec: async () => {
        const doc = mockStore.agents.find((one) => matches(one, filter));
        if (!doc) return null;
        Object.entries($set).forEach(([path, value]) => {
          if (path.startsWith('run.')) doc.run[path.slice(4)] = value;
          else doc[path] = value;
        });
        Object.entries($inc).forEach(([path, by]) => { doc[path] += by; });
        return copy(doc);
      },
    }),
  };
  return {
    AgentModel,
    AgentType: new GraphQLObjectType({ name: 'Agent', fields: { id: { type: GraphQLString } } }),
    AgentEventConfigInput: new GraphQLInputObjectType({
      name: 'AgentEventConfigInput', fields: { kind: { type: GraphQLString } },
    }),
    RESULT_BODY_MAX: 64,
    ERROR_MAX: 32,
  };
});

const { mutation } = require('./agent');
const { signalAgentDelivery } = require('../utils/agentRunWrites');
const { END_CLAIM_MS } = require('../utils/agentRun');

const EMAIL = 'me@example.com';
const DAY = '30-12-2026';
const session = { decodedToken: { email: EMAIL } };
const REPORTS = { kind: 'url', value: 'https://hooks.test/go?goal={{ goal_id }}' };
const SILENT = { kind: 'url', value: 'https://hooks.test/go' };

const seed = (over = {}) => {
  mockStore.agents = [{
    _id: 'a1',
    email: EMAIL,
    taskRef: 'r1',
    startEvent: REPORTS,
    endEvent: REPORTS,
    executionStatus: 'idle',
    run: null,
    successCount: 0,
    failureCount: 0,
    ...over,
  }];
};
const agent = () => mockStore.agents[0];

const begin = (phase, over = {}) => mutation.beginAgentEvent.resolve(null, {
  id: 'a1', phase, day: DAY, goalId: 'g1', visible: true, ...over,
}, session);
const record = (status, over = {}) => mutation.recordAgentExecution.resolve(null, {
  id: 'a1',
  status,
  lastResultType: 'json',
  lastResultBody: '{"message":"Workflow was started"}',
  lastError: null,
  incrementSuccess: 1,
  ...over,
}, session);
const fail = (status = 'failed') => record(status, {
  incrementSuccess: 0, incrementFailure: 1, lastError: 'Failed to fetch',
});
const write = (field, over = {}) => signalAgentDelivery(over.context || session, {
  email: EMAIL,
  goal: { date: DAY, period: 'day', ...over.goal },
  item: {
    id: 'g1', taskRef: 'r1', [field]: 'What the agent wrote', ...over.item,
  },
  field,
});

beforeEach(() => {
  mockStore.onRead = null;
  seed();
});

describe('a run every device can read', () => {
  it('is on the server before the webhook is called', async () => {
    await begin('start');

    expect(agent().executionStatus).toBe('running');
    expect(agent().lastRunAt).toBeInstanceOf(Date);
    expect(agent().run).toMatchObject({
      day: DAY, goalId: 'g1', visible: true, phase: 'start', answeredAt: null, descriptionAt: null, rewardAt: null,
    });
  });

  it('goes start, Description, end, Reward', async () => {
    await begin('start');
    // The workflow server answers at once. Its agent is still working.
    await record('listening');
    expect(agent().executionStatus).toBe('running');
    expect(agent().run.answeredAt).toBeInstanceOf(Date);

    await write('contribution');
    expect(agent().executionStatus).toBe('listening');

    await begin('end');
    expect(agent().executionStatus).toBe('running');
    expect(agent().run).toMatchObject({ phase: 'end', answeredAt: null });
    expect(agent().run.descriptionAt).toBeInstanceOf(Date);

    await record('finished');
    expect(agent().executionStatus).toBe('running');

    await write('reward');
    expect(agent().executionStatus).toBe('finished');
    // One success for the start, one for the end, as before.
    expect(agent().successCount).toBe(2);
    expect(agent().failureCount).toBe(0);
  });

  it('ends with the Description when the agent has no end event', async () => {
    seed({ endEvent: null });
    await begin('start');
    await record('finished');
    expect(agent().executionStatus).toBe('running');

    await write('contribution');
    expect(agent().executionStatus).toBe('finished');
    expect(agent().successCount).toBe(1);
  });

  it('takes the answer as the end of the work when the agent was not told where to write', async () => {
    seed({ startEvent: SILENT, endEvent: SILENT });
    await begin('start');
    await record('listening');
    expect(agent().executionStatus).toBe('listening');

    await begin('end');
    await record('finished');
    expect(agent().executionStatus).toBe('finished');
  });

  it('takes an HTML answer as the result itself', async () => {
    await begin('start');
    await write('contribution');
    await begin('end');
    await record('finished', { lastResultType: 'html', lastResultBody: '<p>Done</p>' });

    expect(agent().executionStatus).toBe('finished');
    expect(agent().lastResultBody).toBe('<p>Done</p>');
  });

  it('starts over on a new run', async () => {
    await begin('start');
    await write('contribution');
    await write('reward');
    expect(agent().executionStatus).toBe('finished');

    await begin('start', { goalId: 'g2', visible: false });
    expect(agent().executionStatus).toBe('running');
    expect(agent().run).toMatchObject({
      goalId: 'g2', visible: false, phase: 'start', descriptionAt: null, rewardAt: null,
    });
  });
});

describe('the agent is faster than its webhook, or the page', () => {
  it('keeps a Description that lands before the start is recorded', async () => {
    await begin('start');
    await write('contribution');
    await record('listening');

    expect(agent().executionStatus).toBe('listening');
    expect(agent().successCount).toBe(1);
  });

  it('accepts the end event\'s answer once the Reward has closed the run', async () => {
    await begin('start');
    await write('contribution');
    await begin('end');
    await write('reward');
    await expect(record('finished')).resolves.toMatchObject({ executionStatus: 'finished' });

    expect(agent().successCount).toBe(2);
    expect(agent().lastResultBody).toContain('Workflow was started');
  });

  it('does not call a run failed because the page lost the answer', async () => {
    await begin('start');
    await write('contribution');
    await fail();
    expect(agent().executionStatus).toBe('listening');
    expect(agent().failureCount).toBe(0);
    expect(agent().lastError).toBeUndefined();
  });

  it.each(['failed', 'idle'])('brings back a run recorded %s when the agent delivers after all', async (status) => {
    await begin('start');
    await fail(status);
    expect(agent().executionStatus).toBe(status);

    await write('contribution');
    expect(agent().executionStatus).toBe('listening');
    expect(agent().lastError).toBe('');
    // Already counted, as the failure it looked like.
    expect(agent()).toMatchObject({ successCount: 0, failureCount: 1 });
  });

  it('decides again when the run changed between the read and the write', async () => {
    await begin('start');
    mockStore.onRead = () => {
      mockStore.onRead = null;
      agent().run.descriptionAt = new Date();
      agent().executionStatus = 'listening';
    };
    await record('listening');

    expect(agent().executionStatus).toBe('listening');
    expect(agent().run.answeredAt).toBeInstanceOf(Date);
  });
});

describe('what counts as the agent delivering', () => {
  beforeEach(() => begin('start'));

  it('is not a Description typed in the app', async () => {
    await write('contribution', { context: { ...session, headers: { origin: 'capacitor://localhost' } } });
    expect(agent().executionStatus).toBe('running');
  });

  it('is a Reward the app saved: only an end event\'s result is written there', async () => {
    await write('reward', { context: { ...session, headers: { origin: 'https://routinenotes.app' } } });
    expect(agent().executionStatus).toBe('finished');
  });

  it('is not an empty text, another day, or another routine', async () => {
    await write('contribution', { item: { contribution: '  ' } });
    await write('contribution', { goal: { date: '29-12-2026' }, item: { id: 'g9' } });
    await write('contribution', { item: { id: 'g9', taskRef: 'r2' } });
    expect(agent().executionStatus).toBe('running');
  });

  it('is any of the routine\'s items that day, for an agent that looks them up itself', async () => {
    await write('contribution', { item: { id: 'g9' } });
    expect(agent().executionStatus).toBe('listening');
  });

  it('is nothing once the run was cancelled', async () => {
    await mutation.recordAgentExecution.resolve(null, {
      id: 'a1', status: 'idle', lastError: 'Run cancelled',
    }, session);
    await write('contribution');
    await write('reward');
    await record('listening');

    expect(agent().executionStatus).toBe('idle');
    expect(agent().lastError).toBe('Run cancelled');
  });

  it('never fails the write it came with', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockStore.onRead = () => { throw new Error('Mongo is away'); };
    await expect(write('contribution')).resolves.toBeUndefined();
    console.error.mockRestore();
  });
});

describe('one device sends the end event', () => {
  beforeEach(async () => {
    await begin('start');
    await write('contribution');
  });

  it('refuses the second one', async () => {
    const answers = await Promise.all([begin('end'), begin('end')].map((p) => p.then(() => 'sent', (e) => e.message)));
    expect(answers.sort()).toEqual(['409:The end event was already sent', 'sent']);
  });

  it('lets it be sent again once the first was never answered', async () => {
    await begin('end');
    agent().run.startedAt = new Date(Date.now() - END_CLAIM_MS - 1000);
    await expect(begin('end')).resolves.toMatchObject({ executionStatus: 'running' });
  });

  it('refuses it when no run is open today', async () => {
    await expect(begin('end', { day: '31-12-2026' })).rejects.toThrow(/409:Agent has no run in progress/);
    await write('reward');
    await expect(begin('end')).rejects.toThrow(/409:Agent has no run in progress \(finished\)/);
  });

  it('closes a run whose end event an older app sent without a word', async () => {
    await record('finished');
    expect(agent().executionStatus).toBe('finished');
    await expect(record('finished')).rejects.toThrow(/409:Agent has no run in progress/);
  });

  it('takes over a run an older app opened', async () => {
    await record('running', { incrementSuccess: 0 });
    expect(agent().run).toBeNull();
    await begin('end');
    expect(agent().run).toMatchObject({ phase: 'end', day: DAY, visible: true });
  });

  it('is null for an agent that is not the caller\'s', async () => {
    seed({ email: 'someone@example.com' });
    await expect(begin('end')).resolves.toBeNull();
    await expect(begin('start')).resolves.toBeNull();
    await expect(record('listening')).resolves.toBeNull();
  });
});
