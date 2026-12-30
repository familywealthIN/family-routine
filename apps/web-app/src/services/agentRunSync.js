/**
 * agentRunSync — keep every open device on the same agent run.
 *
 * The server holds each agent's run (store/agentStore.js) and moves it on when
 * another device sends an event, or when the agent itself writes its goal
 * item's Description or Reward. Nothing tells this device about either, so it
 * asks: every RUNNING_MS while an agent is at work, every INTERVAL_MS
 * otherwise, and as soon as the app comes back into view or online. The
 * question is small (which agents changed), and the agents are read only when
 * one did.
 *
 * A delivery is also news for Home, which shows the text the agent wrote, so
 * it reads today's goals again (services/homeSync.js).
 *
 * It asks only while the app is in view, someone is signed in and there are
 * agents to ask about. The pages fetch the agents themselves when they open.
 */
import agentStore from '../store/agentStore';
import eventBus, { EVENTS } from '../utils/eventBus';
import { onSyncResult } from '../utils/agentSync';
import { syncHome } from './homeSync';

/** While an agent is at work. */
export const RUNNING_MS = 10 * 1000;
/** While none is: another device may start one at any time. */
export const INTERVAL_MS = 30 * 1000;

const state = {
  client: null,
  getEmail: () => '',
  lastSync: 0,
  inFlight: null,
  timer: null,
};

const canAsk = () => (typeof document === 'undefined' || document.visibilityState !== 'hidden')
  && (typeof navigator === 'undefined' || navigator.onLine !== false);

/**
 * Catch up with the server now. Concurrent calls share one run.
 * @returns {Promise<boolean>} whether the server was asked
 */
export function syncAgentRuns() {
  if (!state.client || !canAsk() || !state.getEmail() || !agentStore.agents.length) {
    return Promise.resolve(false);
  }
  if (!state.inFlight) {
    state.lastSync = Date.now();
    state.inFlight = agentStore.sync(state.client).finally(() => {
      state.inFlight = null;
    });
  }
  return state.inFlight;
}

const onTick = () => {
  const gap = agentStore.hasRunInProgress() ? RUNNING_MS : INTERVAL_MS;
  // Half a tick of slack: a timer a millisecond early must not wait for the next.
  if (Date.now() - state.lastSync >= gap - RUNNING_MS / 2) syncAgentRuns();
};

/** Coming back fires several events at once: one question answers them all. */
const onWake = () => {
  if (Date.now() - state.lastSync >= 1000) syncAgentRuns();
};

// The Service Worker finished an event this page could not, and told the server.
onSyncResult(() => { syncAgentRuns(); });

export function stopAgentRunSync() {
  clearInterval(state.timer);
  document.removeEventListener('visibilitychange', onWake);
  window.removeEventListener('online', onWake);
  window.removeEventListener('pageshow', onWake);
  eventBus.$off(EVENTS.AGENT_DELIVERED, syncHome);
  state.client = null;
  state.timer = null;
  state.inFlight = null;
  state.lastSync = 0;
}

/**
 * Start syncing. Idempotent: calling it again replaces the previous wiring.
 *
 * @param {Object}   client    the ApolloClient
 * @param {Object}   opts
 * @param {Function} opts.getEmail  the signed-in email, or '' when signed out
 */
export function startAgentRunSync(client, { getEmail } = {}) {
  stopAgentRunSync();
  state.client = client;
  state.getEmail = getEmail || (() => '');
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('online', onWake);
  window.addEventListener('pageshow', onWake);
  eventBus.$on(EVENTS.AGENT_DELIVERED, syncHome);
  state.timer = setInterval(onTick, RUNNING_MS);
}
