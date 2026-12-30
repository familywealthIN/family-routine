/* eslint-env jest */
import agentStore from '../../store/agentStore';
import eventBus, { EVENTS } from '../../utils/eventBus';
import { syncHome } from '../homeSync';
import {
  startAgentRunSync, stopAgentRunSync, syncAgentRuns, RUNNING_MS, INTERVAL_MS,
} from '../agentRunSync';

jest.mock('../../blob/config', () => ({ graphQLUrl: 'http://localhost/graphql' }), { virtual: true });
jest.mock('../homeSync', () => ({ syncHome: jest.fn(() => Promise.resolve(true)) }));

const AGENT = {
  id: 'a1', taskRef: 'sw', name: 'Day log', executionStatus: 'idle', updatedAt: '1', run: null,
};
const client = { query: jest.fn(() => Promise.resolve({ data: { agents: [AGENT] } })) };

const setVisibility = (state) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
};

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve(); // eslint-disable-line no-await-in-loop
};

describe('agentRunSync', () => {
  let sync;
  let email;

  beforeEach(async () => {
    jest.useFakeTimers('modern');
    jest.setSystemTime(new Date(2026, 10, 11, 9, 0));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await agentStore.fetchAll(client);
    sync = jest.spyOn(agentStore, 'sync').mockImplementation(() => Promise.resolve(true));
    email = 'me@example.com';
    syncHome.mockClear();
    startAgentRunSync(client, { getEmail: () => email });
  });

  afterEach(() => {
    stopAgentRunSync();
    jest.restoreAllMocks();
    agentStore.reset();
    jest.useRealTimers();
  });

  /** Let time pass, and what it started settle. */
  const pass = async (ms) => {
    for (let left = ms; left > 0; left -= 1000) {
      jest.advanceTimersByTime(Math.min(left, 1000));
      await flush(); // eslint-disable-line no-await-in-loop
    }
  };

  it('asks now and then while no agent is at work', async () => {
    await syncAgentRuns();
    sync.mockClear();
    await pass(INTERVAL_MS - RUNNING_MS);
    expect(sync).not.toHaveBeenCalled();
    await pass(RUNNING_MS);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith(client);
  });

  it('asks more often while one is', async () => {
    jest.spyOn(agentStore, 'hasRunInProgress').mockReturnValue(true);
    await pass(3 * RUNNING_MS);
    expect(sync).toHaveBeenCalledTimes(3);
  });

  // The previous question is stamped a moment after its tick.
  it('does not skip a turn over a few milliseconds', async () => {
    jest.spyOn(agentStore, 'hasRunInProgress').mockReturnValue(true);
    await pass(5);
    await syncAgentRuns();
    await pass(RUNNING_MS);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('asks nothing while the app is out of view, and at once when it is back', async () => {
    await syncAgentRuns();
    sync.mockClear();
    setVisibility('hidden');
    await pass(5 * INTERVAL_MS);
    expect(sync).not.toHaveBeenCalled();
    setVisibility('visible');
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('online'));
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('asks nothing while signed out, or without agents', async () => {
    email = '';
    await expect(syncAgentRuns()).resolves.toBe(false);
    email = 'me@example.com';
    agentStore.reset();
    await expect(syncAgentRuns()).resolves.toBe(false);
    expect(sync).not.toHaveBeenCalled();
  });

  it('shares one question between callers', async () => {
    await Promise.all([syncAgentRuns(), syncAgentRuns()]);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  // The text itself is on the goal item, which Home reads.
  it('has Home read the text an agent just wrote', () => {
    eventBus.$emit(EVENTS.AGENT_DELIVERED, { taskRef: 'sw' });
    expect(syncHome).toHaveBeenCalledTimes(1);
  });

  it('stops', async () => {
    stopAgentRunSync();
    await pass(2 * INTERVAL_MS);
    eventBus.$emit(EVENTS.AGENT_DELIVERED, { taskRef: 'sw' });
    expect(sync).not.toHaveBeenCalled();
    expect(syncHome).not.toHaveBeenCalled();
  });
});
