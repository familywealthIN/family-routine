/* eslint-env jest */
/**
 * One run, every device.
 *
 * The server owns the state of an agent's run and this store shows it. Each
 * "device" below is its own copy of the store with its own localStorage; the
 * server in the middle decides with the real rules (apps/server
 * utils/agentRun.js), so this is the contract between the two as well.
 */
import moment from 'moment';
import * as rules from '../../../../server/src/utils/agentRun';

jest.mock('../../blob/config', () => ({ graphQLUrl: 'http://localhost/graphql' }), { virtual: true });

const MINUTE = 60 * 1000;
const START = 'https://hooks.test/start?goal={{ goal_id }}';
const END = 'https://hooks.test/end?goal={{ goal_id }}';
const today = () => moment().format('DD-MM-YYYY');

const nameOf = (document) => document.definitions[0].name.value;
const asksForRun = (document) => /\brun\b/.test(document.loc.source.body);
const refusal = (message) => Object.assign(new Error(`GraphQL error: ${message}`), { graphQLErrors: [{ message }] });

/** The agents API, holding one agent. */
class Server {
  constructor(over = {}) {
    this.keepsRuns = true;
    this.down = [];
    this.calls = [];
    this.clock = 1;
    this.agent = {
      id: 'agent-1',
      name: 'Morning briefing',
      taskRef: 'task-1',
      startEvent: { kind: 'url', value: START },
      endEvent: { kind: 'url', value: END },
      executionStatus: 'idle',
      successCount: 0,
      failureCount: 0,
      lastRunAt: null,
      run: null,
      ...over,
    };
  }

  write(set) {
    const run = { ...(this.agent.run || {}) };
    Object.keys(set).filter((key) => key.startsWith('run.')).forEach((key) => { run[key.slice(4)] = set[key]; });
    const rest = {};
    Object.keys(set).filter((key) => !key.startsWith('run.')).forEach((key) => { rest[key] = set[key]; });
    this.agent = { ...this.agent, ...(Object.keys(run).length ? { run } : {}), ...rest };
    this.clock += 1;
    return this.json();
  }

  json() {
    const out = JSON.parse(JSON.stringify(this.agent), (key, value) => (
      /At$/.test(key) && value ? String(new Date(value).getTime()) : value));
    if (!this.keepsRuns) delete out.run;
    return { ...out, updatedAt: String(this.clock) };
  }

  /** The agent wrote its goal item. */
  deliver(field) {
    const next = rules.signalRun(this.agent, field, new Date());
    if (!next) return;
    this.write({
      executionStatus: next.status, ...next.run, successCount: this.agent.successCount + (next.count ? 1 : 0),
    });
  }

  answer(document, variables = {}) {
    const op = nameOf(document);
    this.calls.push(op);
    if (this.down.includes(op)) throw new Error('Network error: Failed to fetch');
    if (!this.keepsRuns && asksForRun(document)) {
      throw Object.assign(new Error('Response not successful: Received status code 400'), {
        networkError: { result: { errors: [{ message: 'Cannot query field "run" on type "Agent".' }] } },
      });
    }
    const now = new Date();
    if (op === 'getAgents') return { agents: [this.json()] };
    if (op === 'getAgentByTaskRef') return { agentByTaskRef: this.json() };
    if (op === 'getAgentChanges') return { agents: [{ id: this.agent.id, updatedAt: String(this.clock) }] };
    if (op === 'beginAgentEvent') {
      if (variables.phase === 'end') {
        const why = rules.endRefusal(this.agent, variables.day, now);
        if (why) throw refusal(`409:${why}`);
      }
      const run = variables.phase === 'end'
        ? rules.endingRun(this.agent, variables, now) : rules.newRun(variables, 'start', now);
      return { beginAgentEvent: this.write({ executionStatus: 'running', lastRunAt: now, run }) };
    }
    if (op === 'recordAgentExecution') {
      if (!this.keepsRuns || !this.agent.run) {
        return { recordAgentExecution: this.write({ executionStatus: variables.status, lastRunAt: now }) };
      }
      const next = rules.answerRun(this.agent, variables, now);
      if (!next) throw refusal('409:Agent has no run in progress - end event ignored');
      return {
        recordAgentExecution: this.write({
          executionStatus: next.status,
          ...next.run,
          successCount: this.agent.successCount + ((next.count && variables.incrementSuccess) || 0),
          failureCount: this.agent.failureCount + ((next.count && variables.incrementFailure) || 0),
        }),
      };
    }
    return {};
  }

  client() {
    const send = (document, variables) => new Promise((resolve) => {
      resolve({ data: this.answer(document, variables) });
    });
    return {
      query: ({ query, variables }) => send(query, variables),
      mutate: ({ mutation, variables }) => send(mutation, variables),
    };
  }

  count(op) { return this.calls.filter((call) => call === op).length; }
}

/** A phone, a tablet, a browser: its own store and its own storage. */
const openDevice = async (server, storage = new Map()) => {
  const device = { storage, heard: [], vm: { $notify: jest.fn() } };
  const swap = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)); },
    removeItem: (key) => { storage.delete(key); },
  };
  /* The store reads the global when it writes, so each call runs with its own. */
  const own = (fn) => (...args) => {
    Object.defineProperty(global, 'localStorage', { value: swap, configurable: true });
    return fn(...args);
  };
  jest.isolateModules(() => {
    /* eslint-disable global-require */
    device.store = own(() => require('../agentStore').default)();
    const { default: bus, EVENTS } = require('../../utils/eventBus');
    /* eslint-enable global-require */
    bus.$on(EVENTS.AGENT_RUN_FINISHED, () => device.heard.push('finished'));
    bus.$on(EVENTS.AGENT_DELIVERED, () => device.heard.push('delivered'));
  });
  device.apollo = server.client();
  device.badge = () => device.store.statusFor('task-1');
  device.sync = own(() => device.store.sync(device.apollo));
  device.start = own((over = {}) => device.store.fireStartEventIfPresent({
    apollo: device.apollo, vm: device.vm, taskRef: 'task-1', goalId: 'goal-1', ...over,
  }));
  device.end = own((over = {}) => device.store.fireEndEvent({
    apollo: device.apollo, vm: device.vm, taskRef: 'task-1', goalId: 'goal-1', ...over,
  }));
  await own(() => device.store.fetchAll(device.apollo))();
  return device;
};

const respondWith = (body = '{"queued":true}', type = 'application/json', ok = true) => () => Promise.resolve({
  ok,
  status: ok ? 200 : 500,
  statusText: ok ? 'OK' : 'Server Error',
  headers: { get: () => type },
  text: () => Promise.resolve(body),
});

describe('an agent run shared by every device', () => {
  const realStorage = Object.getOwnPropertyDescriptor(global, 'localStorage');
  let server;
  let phone;
  let tablet;

  beforeEach(async () => {
    jest.useFakeTimers('modern');
    jest.setSystemTime(new Date(2026, 10, 11, 9, 0));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn(respondWith());
    server = new Server();
    phone = await openDevice(server);
    tablet = await openDevice(server);
  });

  afterEach(() => {
    Object.defineProperty(global, 'localStorage', realStorage);
    jest.useRealTimers();
    jest.restoreAllMocks();
    delete global.fetch;
  });

  it('follows one run from Start Agent to its result on both devices', async () => {
    await phone.start();
    // The webhook answered; the agent has not written its Description yet.
    expect(phone.badge()).toBe('running');
    await tablet.sync();
    expect(tablet.badge()).toBe('running');

    server.deliver('contribution');
    await Promise.all([phone.sync(), tablet.sync()]);
    expect([phone.badge(), tablet.badge()]).toEqual(['listening', 'listening']);

    await phone.end();
    expect(phone.badge()).toBe('firing');
    await tablet.sync();
    expect(tablet.badge()).toBe('firing');
    expect(phone.heard).not.toContain('finished');

    server.deliver('reward');
    await Promise.all([phone.sync(), tablet.sync()]);
    expect([phone.badge(), tablet.badge()]).toEqual(['finished', 'finished']);
    // Said once on each, and Home is told that there is new text to read.
    expect(phone.heard).toEqual(['delivered', 'delivered', 'finished']);
    expect(tablet.heard).toEqual(['delivered', 'delivered', 'finished']);
    expect(server.agent.successCount).toBe(2);
  });

  it('shows the run on a device opened after it started', async () => {
    await phone.start();
    server.deliver('contribution');
    const laptop = await openDevice(server);
    expect(laptop.badge()).toBe('listening');
    expect(laptop.heard).toEqual([]);
  });

  it('sends the end event from another device than the one that started it', async () => {
    await phone.start();
    server.deliver('contribution');
    await tablet.sync();
    global.fetch.mockClear();

    // The tablet need not know the goal item: the run does.
    await tablet.end({ goalId: null });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toBe('https://hooks.test/end?goal=goal-1');
    expect(tablet.badge()).toBe('firing');
  });

  it('sends the end event once when two devices both think it is theirs', async () => {
    await phone.start();
    server.deliver('contribution');
    await Promise.all([phone.sync(), tablet.sync()]);
    global.fetch.mockClear();

    await Promise.all([phone.end(), tablet.end()]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect([phone.badge(), tablet.badge()]).toEqual(['firing', 'firing']);
    // The refused one says nothing: from where the user stands, it was sent.
    expect(tablet.vm.$notify).not.toHaveBeenCalled();
  });

  it('does not offer to send an end event that has gone out', async () => {
    await phone.start();
    expect(tablet.store.canFireEndEvent('task-1')).toBe(false);
    await tablet.sync();
    expect(tablet.store.canFireEndEvent('task-1')).toBe(true);
    await phone.end();
    await tablet.sync();
    expect(tablet.store.canFireEndEvent('task-1')).toBe(false);
  });

  it('takes a webhook at its word when the agent was not told where to write', async () => {
    server.write({
      startEvent: { kind: 'url', value: 'https://hooks.test/start' },
      endEvent: { kind: 'url', value: 'https://hooks.test/end' },
    });
    await Promise.all([phone.sync(), tablet.sync()]);
    await phone.start();
    expect(phone.badge()).toBe('listening');
    await tablet.sync();
    await phone.end();
    expect(phone.badge()).toBe('finished');
    await tablet.sync();
    expect([phone.heard, tablet.heard]).toEqual([['finished'], ['finished']]);
    // The app says it for the run, so the sender does not say it twice.
    expect(phone.vm.$notify).not.toHaveBeenCalled();
  });

  it('opens the result where it arrived, and only announces it elsewhere', async () => {
    await phone.start();
    server.deliver('contribution');
    await Promise.all([phone.sync(), tablet.sync()]);
    global.fetch.mockImplementation(respondWith('<html><body>Done</body></html>', 'text/html'));
    await phone.end();
    await tablet.sync();
    expect([phone.badge(), tablet.badge()]).toEqual(['finished', 'finished']);
    expect(phone.store.state.resultModalRoutineId).toBe('task-1');
    expect(phone.heard).not.toContain('finished');
    expect(tablet.heard).toContain('finished');
  });

  it('shows a failed start everywhere', async () => {
    global.fetch.mockImplementation(respondWith('nope', 'text/plain', false));
    await phone.start();
    await tablet.sync();
    expect([phone.badge(), tablet.badge()]).toEqual(['failed', 'failed']);
    // Told where it was started, not on every device.
    expect(phone.vm.$notify).toHaveBeenCalledTimes(1);
    expect(tablet.vm.$notify).not.toHaveBeenCalled();
  });

  it('keeps a run nobody asked for silent on every device', async () => {
    await phone.start({ implicit: true });
    await tablet.sync();
    expect([phone.badge(), tablet.badge()]).toEqual(['', '']);
    expect(tablet.store.canFireEndEvent('task-1')).toBe(true);
    await tablet.end();
    server.deliver('reward');
    await Promise.all([phone.sync(), tablet.sync()]);
    expect([phone.badge(), tablet.badge()]).toEqual(['', '']);
    expect(tablet.heard).not.toContain('finished');
  });

  it('drops a cancelled run everywhere', async () => {
    await phone.start();
    await tablet.sync();
    await phone.store.cancelRun(phone.apollo, 'task-1');
    await tablet.sync();
    expect([phone.badge(), tablet.badge()]).toEqual(['', '']);
    expect(tablet.store.canFireEndEvent('task-1')).toBe(false);
  });

  it("does not carry yesterday's run into today", async () => {
    await phone.start();
    server.deliver('contribution');
    jest.setSystemTime(new Date(2026, 10, 12, 7, 0));
    await tablet.sync();
    expect(tablet.badge()).toBe('');
    expect(tablet.store.canFireEndEvent('task-1')).toBe(false);
  });

  describe('an agent that never writes', () => {
    it('leaves a start at its answer after a while', async () => {
      await phone.start();
      jest.advanceTimersByTime(11 * MINUTE);
      await phone.sync();
      expect(phone.badge()).toBe('listening');
    });

    it('takes an answered end event as finished after a while', async () => {
      await phone.start();
      await phone.end();
      jest.advanceTimersByTime(11 * MINUTE);
      await phone.sync();
      expect(phone.badge()).toBe('finished');
      expect(phone.heard).toEqual(['finished']);
    });

    it('calls an end event nobody answered stalled, on another device too, and can send it again', async () => {
      await phone.start();
      server.deliver('contribution');
      await phone.sync();
      // The phone closed while the webhook was still answering.
      global.fetch.mockImplementation(() => new Promise(() => {}));
      phone.end();
      await Promise.resolve();
      await tablet.sync();
      expect(tablet.badge()).toBe('firing');
      expect(tablet.store.isStalled('task-1')).toBe(false);

      jest.advanceTimersByTime(11 * MINUTE);
      await tablet.sync();
      expect(tablet.badge()).toBe('stalled');
      expect(tablet.store.isStalled('task-1')).toBe(true);

      global.fetch = jest.fn(respondWith());
      // From the Agents page, which has no goal item at hand.
      await tablet.store.retryStalledRun({ apollo: tablet.apollo, vm: tablet.vm, taskRef: 'task-1' });
      expect(global.fetch.mock.calls[0][0]).toBe('https://hooks.test/end?goal=goal-1');
      expect(tablet.badge()).toBe('firing');
    });
  });

  describe('when the server cannot be told', () => {
    it('still calls the webhook, and tells the server once it answers', async () => {
      server.down = ['beginAgentEvent'];
      global.fetch.mockImplementation(() => {
        server.down = [];
        return respondWith()();
      });
      await phone.start();
      expect(global.fetch).toHaveBeenCalledTimes(1);
      await tablet.sync();
      expect([phone.badge(), tablet.badge()]).toEqual(['running', 'running']);
    });

    it('keeps what this device knows until the server has a run to show', async () => {
      server.down = ['beginAgentEvent', 'recordAgentExecution'];
      await phone.start();
      expect(phone.badge()).toBe('listening');
      await phone.sync();
      expect(phone.badge()).toBe('listening');
      // The outcome was not booked on the run before this one.
      expect(server.count('recordAgentExecution')).toBe(0);

      // Closing and opening the app does not lose it either.
      const reopened = await openDevice(server, phone.storage);
      expect(reopened.badge()).toBe('listening');

      server.down = [];
      await tablet.start();
      server.deliver('contribution');
      server.deliver('reward');
      await reopened.sync();
      expect(reopened.badge()).toBe('finished');
    });

    it('opens the run it kept on the server before the end event is sent', async () => {
      server.down = ['beginAgentEvent'];
      await phone.start();
      server.down = [];
      expect(phone.store.canFireEndEvent('task-1')).toBe(false);
      expect(await phone.store.adoptLocalRun(phone.apollo, 'task-1')).toBe(true);
      expect(server.agent.run).toMatchObject({ goalId: 'goal-1', visible: true, day: today() });
      expect(phone.store.canFireEndEvent('task-1')).toBe(true);
    });

    it('still sends an end event it could not claim', async () => {
      await phone.start();
      server.deliver('contribution');
      await phone.sync();
      global.fetch.mockClear();
      server.down = ['beginAgentEvent'];
      await phone.end();
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(phone.badge()).toBe('finished');
    });

    it('says when the outcome of an end event was not recorded', async () => {
      await phone.start();
      server.deliver('contribution');
      await phone.sync();
      server.down = ['recordAgentExecution'];
      await phone.end();
      expect(phone.badge()).toBe('finished');
      expect(phone.vm.$notify.mock.calls[0][0].title).toBe('Agent run not recorded');
    });
  });

  it('keeps the later of two answers that arrive in the wrong order', async () => {
    await phone.start();
    const early = server.json();
    server.deliver('contribution');
    await phone.sync();
    await phone.store.fetchByTaskRef({
      query: () => Promise.resolve({ data: { agentByTaskRef: early } }),
    }, 'task-1');
    expect(phone.badge()).toBe('listening');
  });

  it("does not let another device's run hide a start that waits for its task", async () => {
    await phone.start();
    tablet.store.setLocalStatus('task-1', 'waiting');
    await tablet.sync();
    expect(tablet.badge()).toBe('waiting');
    // It gave up waiting: the badge is the run's again.
    tablet.store.clearLocalStatus('task-1');
    expect(tablet.badge()).toBe('running');
  });

  it('leaves the badge on running when the app is reopened while the agent works', async () => {
    await phone.start();
    const reopened = await openDevice(server, phone.storage);
    expect(reopened.badge()).toBe('running');
    server.deliver('contribution');
    await reopened.sync();
    expect(reopened.badge()).toBe('listening');
  });

  it('reads the agents only when one changed', async () => {
    const reads = () => server.count('getAgents');
    const before = reads();
    await tablet.sync();
    expect(reads()).toBe(before);
    await phone.start();
    await tablet.sync();
    expect(reads()).toBe(before + 1);
    expect(tablet.store.hasRunInProgress()).toBe(true);
  });

  describe('a server that does not keep runs yet', () => {
    beforeEach(async () => {
      server = new Server();
      server.keepsRuns = false;
      phone = await openDevice(server);
    });

    it('gets the documents it understands, asked once', async () => {
      expect(phone.store.agents).toHaveLength(1);
      expect(server.count('getAgents')).toBe(2);
      await phone.store.fetchAll(phone.apollo);
      expect(server.count('getAgents')).toBe(3);
    });

    it('works as it did: the badge is this device’s own', async () => {
      await phone.start();
      expect(phone.badge()).toBe('listening');
      await phone.end();
      expect(phone.badge()).toBe('finished');
      expect(phone.vm.$notify.mock.calls.map(([toast]) => toast.title)).toEqual(['Agent finished']);
      expect(server.count('beginAgentEvent')).toBe(0);
      expect(await phone.sync()).toBe(false);
      expect(server.count('getAgentChanges')).toBe(0);
    });
  });
});
