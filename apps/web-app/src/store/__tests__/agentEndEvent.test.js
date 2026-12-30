/* eslint-env jest */
/**
 * Contract test for agentStore.fireEndEvent.
 *
 * An end event CLOSES an agent run, so it may only be dispatched while one is
 * open — the same rule recordAgentExecution enforces server-side.
 *
 * Regression: "Start Task" completes a routine task without running its agent
 * (fireAgent:false), so ticking the goal item it creates fills the task's
 * counter with no run ever opened. The end webhook was dispatched anyway; the
 * server refused the close, and the client booked that refusal as a dispatch
 * failure — resetting an agent that had genuinely finished back to 'idle'.
 */

// The store reads the GraphQL endpoint from the gitignored blob config; only
// the Service Worker job payload uses it, and that path is off in jsdom.
jest.mock('../../blob/config', () => ({ graphQLUrl: 'http://localhost/graphql' }), { virtual: true });

const agentStore = require('../agentStore').default;
const { default: eventBus, EVENTS } = require('../../utils/eventBus');

const makeAgent = (over = {}) => ({
  id: 'agent-1',
  name: 'Morning briefing',
  taskRef: 'task-1',
  startEvent: { kind: 'url', value: 'https://hooks.test/webhook/test-start-flow' },
  endEvent: { kind: 'url', value: 'https://hooks.test/webhook/test-end-flow' },
  executionStatus: 'idle',
  successCount: 3,
  failureCount: 0,
  // The run was opened today — only today's trigger can be closed.
  lastRunAt: String(Date.now()),
  ...over,
});

const jsonResponse = () => Promise.resolve({
  ok: true,
  status: 200,
  statusText: 'OK',
  headers: { get: () => 'application/json' },
  text: () => Promise.resolve('{"done":true}'),
});

// Seeds the store the way the app does — through the agents query.
const seed = async (agent, mutate) => {
  const apollo = {
    query: jest.fn(() => Promise.resolve({ data: { agents: [agent] } })),
    mutate: mutate || jest.fn(() => Promise.resolve({
      data: {
        recordAgentExecution: {
          ...agent, executionStatus: 'finished', successCount: agent.successCount + 1,
        },
      },
    })),
  };
  await agentStore.fetchAll(apollo);
  return apollo;
};

describe('agentStore.fireEndEvent', () => {
  beforeEach(() => {
    global.fetch = jest.fn(jsonResponse);
  });

  afterEach(() => {
    agentStore.reset();
    jest.restoreAllMocks();
    delete global.fetch;
  });

  it.each(['idle', 'finished', 'failed'])(
    'dispatches nothing and records nothing when the agent is %s (no run open)',
    async (executionStatus) => {
      const agent = makeAgent({ executionStatus });
      const apollo = await seed(agent);

      const result = await agentStore.fireEndEvent({
        apollo, vm: { $notify: jest.fn() }, taskRef: 'task-1', goalId: 'goal-1',
      });

      expect(result).toBeNull();
      expect(global.fetch).not.toHaveBeenCalled();
      expect(apollo.mutate).not.toHaveBeenCalled();
      // The record of the run that did happen is left exactly as it was.
      expect(agentStore.agentsByTaskRef['task-1'].executionStatus).toBe(executionStatus);
      expect(agentStore.agentsByTaskRef['task-1'].failureCount).toBe(0);
    },
  );

  it('dispatches once and books exactly one success when a run is open', async () => {
    const agent = makeAgent({ executionStatus: 'listening' });
    const apollo = await seed(agent);
    const vm = { $notify: jest.fn() };

    await agentStore.fireEndEvent({
      apollo, vm, taskRef: 'task-1', goalId: 'goal-1',
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith('https://hooks.test/webhook/test-end-flow', { method: 'GET' });
    expect(apollo.mutate).toHaveBeenCalledTimes(1);
    expect(apollo.mutate.mock.calls[0][0].variables).toMatchObject({
      id: 'agent-1', status: 'finished', incrementSuccess: 1, incrementFailure: 0,
    });
    expect(agentStore.agentsByTaskRef['task-1'].executionStatus).toBe('finished');
  });

  it("leaves a run opened on a previous day alone — today's ticks cannot close it", async () => {
    const yesterday = String(Date.now() - 36 * 60 * 60 * 1000);
    const agent = makeAgent({ executionStatus: 'listening', lastRunAt: yesterday });
    const apollo = await seed(agent);

    const result = await agentStore.fireEndEvent({
      apollo, vm: { $notify: jest.fn() }, taskRef: 'task-1', goalId: 'goal-1',
    });

    expect(result).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(apollo.mutate).not.toHaveBeenCalled();
  });

  it('never books a failure when the server refuses to record the close', async () => {
    const agent = makeAgent({ executionStatus: 'listening' });
    const refuse = jest.fn(() => Promise.reject(
      new Error('409:Agent has no run in progress (idle) - end event ignored'),
    ));
    const apollo = await seed(agent, refuse);
    const vm = { $notify: jest.fn() };
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await agentStore.fireEndEvent({
      apollo, vm, taskRef: 'task-1', goalId: 'goal-1',
    });

    expect(result).toBeNull();
    // The refused record is the only mutation — no second one booking a
    // failure and overwriting the status the refusal protects.
    expect(apollo.mutate).toHaveBeenCalledTimes(1);
    expect(agentStore.agentsByTaskRef['task-1'].executionStatus).toBe('listening');
    // ...and it says so rather than failing silently.
    expect(vm.$notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }));
  });
});

// Beta, 29 Dec 2026: a start webhook that answered 500 only moved the badge to
// "failed", which Home did not draw, so nothing told the user.
describe('agentStore — how an event ended is reported', () => {
  const refused = () => Promise.resolve({
    ok: false,
    status: 500,
    statusText: 'Internal Server Error',
    headers: { get: () => 'text/plain' },
    text: () => Promise.resolve('boom'),
  });
  const echo = (agent) => jest.fn(({ variables }) => Promise.resolve({
    data: { recordAgentExecution: { ...agent, executionStatus: variables.status, lastRunAt: String(Date.now()) } },
  }));
  let settled;
  const listener = (payload) => settled.push(payload);

  beforeEach(() => {
    settled = [];
    eventBus.$on(EVENTS.AGENT_EVENT_SETTLED, listener);
    global.fetch = jest.fn(jsonResponse);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    eventBus.$off(EVENTS.AGENT_EVENT_SETTLED, listener);
    agentStore.reset();
    jest.restoreAllMocks();
    delete global.fetch;
  });

  const start = async (over = {}, agentOver = {}) => {
    const agent = makeAgent({ lastRunAt: null, ...agentOver });
    const apollo = await seed(agent, over.mutate || echo(agent));
    const vm = { $notify: jest.fn() };
    const result = await agentStore.fireStartEventIfPresent({
      apollo, vm, taskRef: 'task-1', implicit: !!over.implicit,
    });
    return { vm, result };
  };

  it('names the agent and the answer when a start the user asked for is refused', async () => {
    global.fetch = jest.fn(refused);
    const { vm, result } = await start();

    expect(result.ok).toBe(false);
    expect(vm.$notify).toHaveBeenCalledTimes(1);
    expect(vm.$notify).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Morning briefing did not start',
      text: 'The start event answered 500. Tap Try again on the routine.',
      type: 'error',
    }));
    expect(settled).toEqual([{
      taskRef: 'task-1', name: 'Morning briefing', phase: 'start', ok: false, implicit: false, again: false,
    }]);
    expect(agentStore.statusFor('task-1')).toBe('failed');
  });

  it('says so when the webhook cannot be reached at all', async () => {
    global.fetch = jest.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const { vm, result } = await start();

    expect(result).toBeNull();
    expect(vm.$notify).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('could not be reached'),
    }));
    expect(settled).toHaveLength(1);
  });

  it('keeps a failed run nobody asked for off the screen', async () => {
    global.fetch = jest.fn(refused);
    const { vm } = await start({ implicit: true });

    expect(vm.$notify).not.toHaveBeenCalled();
    expect(settled).toEqual([expect.objectContaining({ ok: false, implicit: true })]);
    expect(agentStore.statusFor('task-1')).toBe('');
  });

  it('reports an accepted start without a toast, and knows a second run of the day', async () => {
    const first = await start();
    expect(first.vm.$notify).not.toHaveBeenCalled();
    await start({}, { lastRunAt: String(Date.now()) });
    expect(settled).toEqual([
      expect.objectContaining({ phase: 'start', ok: true, again: false }),
      expect.objectContaining({ phase: 'start', ok: true, again: true }),
    ]);
  });

  it('does not call a start failed because only its record could not be saved', async () => {
    const { vm } = await start({ mutate: jest.fn(() => Promise.reject(new Error('offline'))) });

    expect(settled).toEqual([expect.objectContaining({ phase: 'start', ok: true })]);
    expect(vm.$notify).not.toHaveBeenCalled();
    expect(agentStore.statusFor('task-1')).toBe('listening');
  });

  it('says a run did not finish when its end event is refused', async () => {
    const agent = makeAgent({ executionStatus: 'listening' });
    const apollo = await seed(agent, echo(agent));
    agentStore.setLocalStatus('task-1', 'listening');
    global.fetch = jest.fn(refused);
    const vm = { $notify: jest.fn() };
    await agentStore.fireEndEvent({
      apollo, vm, taskRef: 'task-1', goalId: 'goal-1',
    });

    expect(vm.$notify).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Morning briefing did not finish',
    }));
    expect(settled).toEqual([expect.objectContaining({ phase: 'end', ok: false, implicit: false })]);
  });
});

describe("agentStore — badges are only about today's trigger", () => {
  afterEach(() => {
    agentStore.reset();
    jest.restoreAllMocks();
  });

  it('shows a badge set today', () => {
    agentStore.setLocalStatus('task-1', 'listening');
    expect(agentStore.statusFor('task-1')).toBe('listening');
  });

  it('shows nothing once the day the badges were set has passed', () => {
    agentStore.setLocalStatus('task-1', 'finished');
    agentStore.state.statusDay = '01-01-2020';
    expect(agentStore.statusFor('task-1')).toBe('');
  });

  it('drops every previous-day badge when a new one is set after midnight', () => {
    agentStore.setLocalStatus('task-1', 'listening');
    agentStore.state.statusDay = '01-01-2020';
    agentStore.setLocalStatus('task-2', 'running');
    expect(agentStore.statusByRoutineId['task-1']).toBeUndefined();
    expect(agentStore.statusFor('task-2')).toBe('running');
  });
});

// "Stuck in listening": the start's outcome was recorded only after the webhook
// answered, so closing the app meanwhile left the server on yesterday's run
// while this device's badge said "listening" — and the end event was refused.
describe('agentStore — the server learns of a run before its webhook answers', () => {
  const recorded = (apollo) => apollo.mutate.mock.calls.map(([{ variables }]) => variables.status);
  const echo = (agent) => jest.fn(({ variables }) => Promise.resolve({
    data: { recordAgentExecution: { ...agent, executionStatus: variables.status, lastRunAt: String(Date.now()) } },
  }));

  beforeEach(() => {
    global.fetch = jest.fn(jsonResponse);
  });

  afterEach(() => {
    agentStore.reset();
    jest.restoreAllMocks();
    delete global.fetch;
  });

  it('records the run open, then its outcome', async () => {
    const agent = makeAgent({ lastRunAt: String(Date.now() - 2 * 864e5) });
    const apollo = await seed(agent, echo(agent));
    let atDispatch;
    global.fetch = jest.fn(() => {
      atDispatch = recorded(apollo);
      return jsonResponse();
    });
    await agentStore.fireStartEventIfPresent({ apollo, vm: {}, taskRef: 'task-1' });
    expect(atDispatch).toEqual(['running']);
    expect(recorded(apollo)).toEqual(['running', 'listening']);
  });

  it('re-opens a run this device started today but the server never recorded', async () => {
    const agent = makeAgent({ executionStatus: 'listening', lastRunAt: String(Date.now() - 864e5) });
    const apollo = await seed(agent, echo(agent));
    expect(agentStore.canFireEndEvent('task-1')).toBe(false);
    agentStore.setLocalStatus('task-1', 'listening');

    expect(await agentStore.adoptLocalRun(apollo, 'task-1')).toBe(true);
    expect(recorded(apollo)).toEqual(['listening']);
    expect(agentStore.canFireEndEvent('task-1')).toBe(true);
  });

  it('adopts nothing without a badge from today, or when the server already has the run', async () => {
    const stale = makeAgent({ executionStatus: 'listening', lastRunAt: String(Date.now() - 864e5) });
    let apollo = await seed(stale, echo(stale));
    expect(await agentStore.adoptLocalRun(apollo, 'task-1')).toBe(false);
    agentStore.reset();

    const open = makeAgent({ executionStatus: 'listening' });
    apollo = await seed(open, echo(open));
    agentStore.setLocalStatus('task-1', 'listening');
    expect(await agentStore.adoptLocalRun(apollo, 'task-1')).toBe(false);
    expect(apollo.mutate).not.toHaveBeenCalled();
  });
});
