import Vue from 'vue';
import moment from 'moment';
import { ranToday, AGENT_STALL_MS } from '@routine-notes/ui/constants/agents';
import eventBus, { EVENTS } from '../utils/eventBus';
import readResponseBody from '../utils/responseBody';
import {
  AGENTS_QUERY,
  AGENT_BY_TASK_REF_QUERY,
  ADD_AGENT_MUTATION,
  UPDATE_AGENT_MUTATION,
  DELETE_AGENT_MUTATION,
  RECORD_AGENT_EXECUTION_MUTATION,
  MARK_GOAL_ITEM_READY_MUTATION,
} from '../composables/useAgentQueries';
import { UPDATE_GOAL_ITEM_REWARD_MUTATION } from '../composables/useGoalMutations';
import {
  bgSyncSupported, enqueueAgentJob, settleAgentJob, drainDoneJobs, onSyncResult,
} from '../utils/agentSync';
import { graphQLUrl } from '../blob/config';
import { getSessionItem } from '../token';
import { GC_AUTH_TOKEN } from '../constants/settings';

const RESULT_BODY_MAX = 65536;
const ERROR_MAX = 2048;

// A run is open from the moment the start event is dispatched until an end
// event closes it — the same window recordAgentExecution guards server-side
// (resolvers/agent.js). Read off the persisted agent doc, not the day-scoped
// badge: an implicitly started run has no badge but is still open.
const RUN_OPEN_STATUSES = ['running', 'listening'];

const cap = (value, max) => {
  if (typeof value !== 'string') return value;
  return value.length > max ? value.slice(0, max) : value;
};

const sanitizeEventInput = (event) => {
  if (!event || !event.kind || typeof event.value !== 'string') return null;
  return { kind: event.kind, value: event.value };
};

const stripGraphqlMeta = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  const out = { ...obj };
  delete out.__typename;
  return out;
};

const state = Vue.observable({
  agents: [],
  agentsByTaskRef: {},
  statusByRoutineId: {},
  // The day ('DD-MM-YYYY') the badges in statusByRoutineId belong to. Badges are
  // only ever about TODAY's trigger, so readers compare this to today.
  statusDay: '',
  // taskRef -> when the end event first became DUE for the open run (ms epoch).
  // Day-scoped and persisted beside the badges, because the stall has to still
  // be visible after a reload (D-13). Not "when the run started": a run may
  // legitimately listen for hours, so only the time since the end event was
  // owed can bound anything.
  endDueByRoutineId: {},
  // taskRef -> an end-event dispatch this page has on the wire right now. A run
  // mid-dispatch is not stalled, however long it has been due.
  endInFlightByRoutineId: {},
  lastResultByRoutineId: {},
  loading: false,
  error: null,
  resultModalRoutineId: null,
});

const indexAgents = () => {
  const map = {};
  state.agents.forEach((agent) => {
    if (agent.taskRef) map[agent.taskRef] = agent;
  });
  state.agentsByTaskRef = map;
};

const upsertAgent = (agent) => {
  if (!agent) return;
  const idx = state.agents.findIndex((a) => a.id === agent.id);
  if (idx === -1) state.agents.push(agent);
  else Vue.set(state.agents, idx, agent);
  indexAgents();
};

const removeAgentLocal = (id) => {
  state.agents = state.agents.filter((a) => a.id !== id);
  indexAgents();
};

// Agent status badges (running/listening/done) are day-scoped and persisted to
// localStorage so they survive closing and reopening the app. A new day starts
// clean — yesterday's badges never leak into today.
const STATUS_STORAGE_KEY = 'agent-status-by-day';
const todayKey = () => moment().format('DD-MM-YYYY');
const now = () => (typeof Date !== 'undefined' ? Date.now() : 0);

// Per-task metadata for a 'running' badge: when it started and where it should
// resolve to. 'running' is an in-flight, page-owned state — the fetch that set
// it lives in this tab. If the tab dies mid-flight the badge would stick on
// 'running' forever, so we remember what it should become and un-stick it on
// the next load (which, by definition, has no in-flight dispatch).
let statusMeta = {};

const persistStatus = () => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify({
      // The day the badges were SET on — not the day they are written. Stamping
      // todayKey() here re-dated yesterday's badges as today's whenever the app
      // stayed open across midnight and then wrote any status.
      day: state.statusDay || todayKey(),
      statuses: state.statusByRoutineId,
      meta: statusMeta,
      endDue: state.endDueByRoutineId,
    }));
  } catch (e) {
    // ignore quota / serialization errors — persistence is best-effort
  }
};

// A badge set on another day is gone: drop every badge if the day rolled over
// since they were set (the app stayed open across midnight).
const rollStatusDay = () => {
  const today = todayKey();
  if (state.statusDay === today) return;
  Object.keys(state.statusByRoutineId).forEach((taskRef) => Vue.delete(state.statusByRoutineId, taskRef));
  Object.keys(state.endDueByRoutineId).forEach((taskRef) => Vue.delete(state.endDueByRoutineId, taskRef));
  statusMeta = {};
  state.statusDay = today;
};

/**
 * The end event is owed for this routine's open run. Called by the one owner of
 * the end rule (the page's `maybeFireAgentEndEvent`, once the slot counter is
 * full) and kept at the FIRST time it was owed — the bound is measured from
 * when the run should have closed, not from the last time anything looked.
 */
const markEndDue = (taskRef) => {
  if (!taskRef) return;
  rollStatusDay();
  if (state.endDueByRoutineId[taskRef]) return;
  Vue.set(state.endDueByRoutineId, taskRef, now());
  persistStatus();
};

const clearEndDue = (taskRef) => {
  if (!taskRef || state.endDueByRoutineId[taskRef] === undefined) return;
  Vue.delete(state.endDueByRoutineId, taskRef);
  persistStatus();
};

// resolveTo is only meaningful for a 'running' status — where the badge should
// land if this page dies before the dispatch resolves.
const setStatus = (taskRef, status, resolveTo) => {
  rollStatusDay();
  Vue.set(state.statusByRoutineId, taskRef, status);
  if (status === 'running') {
    statusMeta[taskRef] = { at: now(), resolveTo: resolveTo || 'finished' };
  } else {
    delete statusMeta[taskRef];
  }
  persistStatus();
  eventBus.$emit(EVENTS.AGENT_STATUS_CHANGED, { taskRef, status });
};

const clearStatus = (taskRef) => {
  rollStatusDay();
  if (state.statusByRoutineId[taskRef] === undefined) return;
  Vue.delete(state.statusByRoutineId, taskRef);
  delete statusMeta[taskRef];
  persistStatus();
  eventBus.$emit(EVENTS.AGENT_STATUS_CHANGED, { taskRef, status: '' });
};

// Wipe all badges (a new day, or logout). Persists the empty state under today.
const clearDayStatuses = () => {
  Object.keys(state.statusByRoutineId).forEach((taskRef) => Vue.delete(state.statusByRoutineId, taskRef));
  Object.keys(state.endDueByRoutineId).forEach((taskRef) => Vue.delete(state.endDueByRoutineId, taskRef));
  statusMeta = {};
  state.statusDay = todayKey();
  persistStatus();
};

// Today's badge for a task, or '' — a badge from another day never shows.
const statusFor = (taskRef) => {
  if (!taskRef || state.statusDay !== todayKey()) return '';
  return state.statusByRoutineId[taskRef] || '';
};

// Restore day-scoped badges on load — but only for the SAME day, so reopening
// the app on a new day shows no stale agent tags.
const hydrateStatus = () => {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(STATUS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.day === todayKey() && parsed.statuses) {
      state.statusDay = parsed.day;
      const meta = parsed.meta || {};
      // An end event that was already due before the reload is still due: the
      // reload is exactly the session boundary the stall used to hide behind.
      const endDue = parsed.endDue || {};
      Object.keys(endDue).forEach((taskRef) => {
        if (endDue[taskRef]) Vue.set(state.endDueByRoutineId, taskRef, endDue[taskRef]);
      });
      let resolvedAny = false;
      Object.keys(parsed.statuses).forEach((taskRef) => {
        let status = parsed.statuses[taskRef];
        // 'waiting' is page-owned like 'running', but unlike 'running' the
        // dispatch never left — the page died still waiting for a goal id. It
        // has no outcome to resolve to, so the badge is simply dropped.
        if (status === 'waiting') {
          resolvedAny = true;
          return;
        }
        // A persisted 'running' is stale: the dispatch that set it died with
        // the previous page. Resolve it to where it was headed — a start event
        // with an end trigger becomes 'listening'; anything else 'finished' —
        // so a badge never sticks on 'running' after close/reopen. When the
        // Service Worker completes a dispatch in the background it overwrites
        // this with the real outcome.
        if (status === 'running') {
          status = (meta[taskRef] && meta[taskRef].resolveTo) || 'finished';
          resolvedAny = true;
        } else if (meta[taskRef]) {
          statusMeta[taskRef] = meta[taskRef];
        }
        Vue.set(state.statusByRoutineId, taskRef, status);
      });
      // Persist the resolved view so storage matches what's shown (and a stale
      // 'running' isn't re-resolved on every future load).
      if (resolvedAny) persistStatus();
    } else {
      localStorage.removeItem(STATUS_STORAGE_KEY);
      state.statusDay = todayKey();
    }
  } catch (e) {
    // ignore malformed storage
  }
};

hydrateStatus();

// Adopt an outcome the Service Worker produced for a dispatch the page couldn't
// finish (closed mid-flight). Only overwrites a badge that's actually shown —
// silent/implicit runs stay silent, and a cleared badge stays cleared.
const TERMINAL_STATUSES = ['finished', 'failed'];
const isTodayTimestamp = (at) => {
  if (!at) return true; // no timestamp to judge by: fall back to the badge guard
  return moment(at).format('DD-MM-YYYY') === todayKey();
};
const applySyncResult = (taskRef, resolvedStatus, createdAt) => {
  if (!taskRef || !resolvedStatus) return;
  // A replay of a dispatch from another day is not about today's trigger.
  if (!isTodayTimestamp(createdAt)) return;
  if (state.statusDay !== todayKey()) return;
  if (state.statusByRoutineId[taskRef] === undefined) return;
  // Don't regress a task that already reached a terminal state — e.g. its end
  // event finished — back to an in-flight 'running'/'listening' just because a
  // background-sync replay of the earlier START job reports late. The end
  // event's outcome is the more recent truth.
  const current = state.statusByRoutineId[taskRef];
  if (TERMINAL_STATUSES.includes(current) && !TERMINAL_STATUSES.includes(resolvedStatus)) return;
  setStatus(taskRef, resolvedStatus);
};

// Live results from an in-flight SW dispatch (page reopened while it ran).
onSyncResult((data) => applySyncResult(data.taskRef, data.resolvedStatus, data.createdAt));
// Results the SW completed entirely while the app was closed.
drainDoneJobs().then((jobs) => {
  jobs.forEach((j) => applySyncResult(j.taskRef, j.outcome && j.outcome.resolvedStatus, j.createdAt));
}).catch(() => {});

// A task is "visible" (shows badges) once it has a status — only explicit
// "Start Agent" presses set one; implicit fires (Start Task/tick/redeem) run
// silently and never set a status. Because the status is persisted, the
// visibility survives reload, so an end event still shows running/done after
// reopening the app. Presence-of-status replaces the old in-memory Set.
const isStatusVisible = (taskRef) => state.statusDay === todayKey()
  && state.statusByRoutineId[taskRef] !== undefined;

const setResult = (taskRef, result) => {
  Vue.set(state.lastResultByRoutineId, taskRef, result);
};

/** Why an event failed, in words: the webhook's answer, or that there was none. */
const failureReason = (phase, result) => {
  const status = result && result.status;
  return status
    ? `The ${phase} event answered ${status}.`
    : `The ${phase} event could not be reached.`;
};

/**
 * Say how a start or end event ended. Whoever pressed the button, the outcome
 * is only known here, so this is the one place that reports it: a page that
 * logs runs listens to the event, and a run the user started and that failed
 * gets a toast on whichever screen they are on. An implicit run stays silent.
 */
const settleEvent = (vm, {
  taskRef, agent, phase, ok, visible, again = false, result = null,
}) => {
  eventBus.$emit(EVENTS.AGENT_EVENT_SETTLED, {
    taskRef, name: agent.name || 'Agent', phase, ok, implicit: !visible, again,
  });
  if (ok || !visible || !vm || !vm.$notify) return;
  vm.$notify({
    title: `${agent.name || 'Agent'} did not ${phase === 'start' ? 'start' : 'finish'}`,
    text: `${failureReason(phase, result)} Tap Try again on the routine.`,
    group: 'notify',
    type: 'error',
    duration: 6000,
  });
};

// Status to persist to the agent doc. Implicit (silent) failures never write a
// "failed" state — the user didn't start the agent — but the failure count
// still increments for diagnostics.
const recordedStatus = (visible, ok, okStatus) => {
  if (ok) return okStatus;
  return visible ? 'failed' : 'idle';
};

const sniffResultType = (response) => {
  const ct = (response && response.headers && (response.headers['content-type'] || response.headers['Content-Type'])) || '';
  if (typeof ct === 'string' && ct.toLowerCase().includes('html')) return 'html';
  if (typeof ct === 'string' && ct.toLowerCase().includes('json')) return 'json';
  if (response && typeof response.data === 'object') return 'json';
  const data = response && response.data;
  if (typeof data === 'string' && /<\s*html/i.test(data)) return 'html';
  return 'json';
};

// The `{{ goal_id }}` placeholder (constants/agents GOAL_ID_PLACEHOLDER). Not
// global: `retryStalledRun` tests it, and a /g regex carries lastIndex between
// calls.
const GOAL_ID_PATTERN = /\{\{\s*goal_id\s*\}\}/;

const substituteGoalId = (value, goalId) => {
  if (typeof value !== 'string' || !goalId) return value;
  return value.replace(/\{\{\s*goal_id\s*\}\}/g, String(goalId));
};

const isHttpUrl = (value) => /^https?:\/\//i.test(value);

const inferKind = (value) => {
  const trimmed = (value || '').trim();
  if (trimmed.toLowerCase().startsWith('curl ')) return 'curl';
  if (isHttpUrl(trimmed)) return 'url';
  return null;
};

// Background Sync can only replay a plain URL GET (not curl/log/notify). Returns
// the final, goal-id-substituted URL for a url-kind event, else null.
const resolveUrlEvent = (event, goalId) => {
  if (!event || !event.value) return null;
  const value = substituteGoalId(event.value, goalId);
  const kind = event.kind || inferKind(value);
  return (kind === 'url' || isHttpUrl(value)) ? value : null;
};

// Enqueue a background-sync safety-net job for a url-kind dispatch. Returns the
// job id (or null when unsupported / not a url event) so the caller can settle
// it once the page finishes the dispatch itself.
const enqueueDispatchJob = ({
  taskRef, agent, event, phase, hasEnd, goalId, goalDate, goalPeriod,
}) => {
  if (!bgSyncSupported()) return Promise.resolve(null);
  const url = resolveUrlEvent(event, goalId);
  if (!url) return Promise.resolve(null);
  const at = (typeof Date !== 'undefined') ? Date.now() : 0;
  return enqueueAgentJob({
    id: `${taskRef}:${phase}:${at}`,
    taskRef,
    agentId: agent.id,
    phase,
    hasEnd: !!hasEnd,
    url,
    goalId: goalId || null,
    goalDate: goalDate || null,
    goalPeriod: goalPeriod || null,
    graphqlUrl: graphQLUrl,
    token: getSessionItem(GC_AUTH_TOKEN) || null,
    createdAt: at,
  });
};

const dispatchEvent = async ({ vm, event, goalId }) => {
  const value = substituteGoalId(event.value, goalId);
  const kind = event.kind || inferKind(value);

  if (kind === 'log') {
    const line = value.replace(/^log:\s*/, '');
    console.log('[agent:log]', line);
    return {
      ok: true, status: 200, headers: {}, data: { logged: line }, type: 'json',
    };
  }

  if (kind === 'notify') {
    const body = value.replace(/^notify:\s*/, '');
    if (vm && vm.$notify) {
      vm.$notify({
        title: 'Agent', text: body, group: 'notify', type: 'info', duration: 4000,
      });
    } else {
      console.log('[agent:notify]', body);
    }
    return {
      ok: true, status: 200, headers: {}, data: { notified: body }, type: 'json',
    };
  }

  if (kind === 'curl' && vm && vm.$curl) {
    const response = await vm.$curl.execute(value);
    return { ...response, type: sniffResultType(response) };
  }

  if (kind === 'url' || isHttpUrl(value)) {
    const response = await fetch(value, { method: 'GET' });
    const ct = response.headers.get('content-type') || '';
    const data = await readResponseBody(response);
    const wrapped = {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      headers: { 'content-type': ct },
      data,
    };
    return { ...wrapped, type: sniffResultType(wrapped) };
  }

  throw new Error(`Unsupported agent event kind: ${kind}`);
};

const recordExecution = async (apollo, variables) => {
  if (!apollo) return null;
  const { data } = await apollo.mutate({
    mutation: RECORD_AGENT_EXECUTION_MUTATION,
    variables,
  });
  return data && data.recordAgentExecution;
};

// Record a run as open, with no counters: the outcome is recorded separately.
const openRun = async (apollo, agent, status = 'running') => {
  if (!apollo || !agent) return false;
  try {
    const updated = await recordExecution(apollo, { id: agent.id, status });
    if (updated) upsertAgent(updated);
    // A run that has just opened owes no end event yet, so an earlier run's due
    // stamp must not make this one read stalled the moment it starts.
    clearEndDue(agent.taskRef);
    return !!updated;
  } catch (err) {
    console.warn('[agentStore] could not record the run as open', err);
    return false;
  }
};

const actions = {
  async fetchAll(apollo) {
    if (!apollo) return [];
    state.loading = true;
    state.error = null;
    try {
      const { data } = await apollo.query({
        query: AGENTS_QUERY,
        fetchPolicy: 'network-only',
      });
      state.agents = (data && data.agents) ? data.agents : [];
      indexAgents();
      return state.agents;
    } catch (err) {
      state.error = err;
      console.error('[agentStore.fetchAll]', err);
      return [];
    } finally {
      state.loading = false;
    }
  },

  async fetchByTaskRef(apollo, taskRef) {
    if (!apollo || !taskRef) return null;
    try {
      const { data } = await apollo.query({
        query: AGENT_BY_TASK_REF_QUERY,
        variables: { taskRef },
        fetchPolicy: 'network-only',
      });
      const agent = data && data.agentByTaskRef;
      if (agent) upsertAgent(agent);
      else if (state.agentsByTaskRef[taskRef]) {
        removeAgentLocal(state.agentsByTaskRef[taskRef].id);
      }
      return agent;
    } catch (err) {
      console.error('[agentStore.fetchByTaskRef]', err);
      return null;
    }
  },

  getByTaskRef(taskRef) {
    return state.agentsByTaskRef[taskRef] || null;
  },

  async add(apollo, input) {
    const { data } = await apollo.mutate({
      mutation: ADD_AGENT_MUTATION,
      variables: {
        name: input.name,
        taskRef: input.taskRef,
        startEvent: sanitizeEventInput(input.startEvent),
        endEvent: input.endEvent ? sanitizeEventInput(input.endEvent) : null,
      },
    });
    const agent = data && data.addAgent;
    upsertAgent(agent);
    return agent;
  },

  async update(apollo, id, patch) {
    const { data } = await apollo.mutate({
      mutation: UPDATE_AGENT_MUTATION,
      variables: {
        id,
        name: patch.name,
        startEvent: patch.startEvent ? sanitizeEventInput(patch.startEvent) : undefined,
        endEvent: patch.endEvent !== undefined ? sanitizeEventInput(patch.endEvent) : undefined,
      },
    });
    const agent = data && data.updateAgent;
    upsertAgent(agent);
    return agent;
  },

  async remove(apollo, id) {
    await apollo.mutate({
      mutation: DELETE_AGENT_MUTATION,
      variables: { id },
    });
    removeAgentLocal(id);
  },

  setLocalStatus(taskRef, status) {
    setStatus(taskRef, status);
  },

  // Drop a badge entirely (as opposed to setting it to ''). Used to retire a
  // 'waiting' badge whose goal item never materialised.
  clearLocalStatus(taskRef) {
    clearStatus(taskRef);
  },

  /**
   * This device's badge says a run is open today but the server does not know
   * it (the start was recorded before `openRun` existed, or that write
   * failed). The badge is only ever set by an explicit Start Agent here today,
   * so it is evidence enough: open the run on the server so the end event can
   * close it. Returns whether it did.
   */
  async adoptLocalRun(apollo, taskRef) {
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent || !RUN_OPEN_STATUSES.includes(statusFor(taskRef))) return false;
    if (RUN_OPEN_STATUSES.includes(agent.executionStatus) && ranToday(agent)) return false;
    return openRun(apollo, agent, 'listening');
  },

  /** Today's badge for a task ('' when none, or when it was set another day). */
  statusFor(taskRef) {
    return statusFor(taskRef);
  },

  clearResult(taskRef) {
    Vue.delete(state.lastResultByRoutineId, taskRef);
    if (state.resultModalRoutineId === taskRef) state.resultModalRoutineId = null;
  },

  openResultModal(taskRef) {
    state.resultModalRoutineId = taskRef;
  },

  // Open the result modal with a previously-saved transcript (a goal item's
  // reward HTML), independent of any live agent run.
  showSavedResult(taskRef, html) {
    if (!html) return;
    setResult(taskRef, { type: 'html', body: html });
    state.resultModalRoutineId = taskRef;
  },

  closeResultModal() {
    state.resultModalRoutineId = null;
  },

  async fireStartEventIfPresent({
    apollo, vm, taskRef, goalId, goalDate, goalPeriod, implicit = false,
  }) {
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent || !agent.startEvent || !agent.startEvent.value) return null;

    // Only an explicit Start Agent shows badges. An implicit fire runs
    // silently and clears any stale badge so nothing flashes. Setting a status
    // is what marks the task "visible" — persisted, so it survives reload.
    const visible = !implicit;
    const hasEnd = !!(agent.endEvent && agent.endEvent.value);
    // Read before the run is opened below, which stamps today on the agent.
    const again = ranToday(agent);
    if (visible) {
      // If this start dies mid-flight, a reopen should land on 'listening'
      // (start fired, waiting for the end trigger) or 'finished' if there is
      // no end event.
      setStatus(taskRef, 'running', hasEnd ? 'listening' : 'finished');
    } else {
      clearStatus(taskRef);
    }
    // Safety net: if this tab dies before the dispatch resolves, the Service
    // Worker replays the job and reports the real outcome. Only for visible
    // (user-started) url dispatches; settled below once the page finishes.
    const jobIdP = visible
      ? enqueueDispatchJob({
        taskRef, agent, event: agent.startEvent, phase: 'start', hasEnd, goalId, goalDate, goalPeriod,
      })
      : Promise.resolve(null);
    const settleJob = () => jobIdP.then((jid) => (jid ? settleAgentJob(jid) : null)).catch(() => {});
    const show = (s) => { if (visible) setStatus(taskRef, s); };
    // Tell the server the run is open BEFORE the webhook is called. The
    // outcome below is only recorded once the webhook answers, and a slow one
    // (or the app being closed meanwhile) used to leave the server on
    // yesterday's run: this device's badge said "listening" while the end
    // event, which the server gates on a run opened today, was refused.
    await openRun(apollo, agent);
    try {
      const result = await dispatchEvent({
        vm, event: stripGraphqlMeta(agent.startEvent), goalId,
      });
      settleJob();

      const ok = result && (result.ok !== false);
      let nextStatus;
      if (!ok) nextStatus = 'failed';
      else if (agent.endEvent && agent.endEvent.value) nextStatus = 'listening';
      else nextStatus = 'finished';
      const resultData = result && result.data;
      const resultType = result && result.type;
      const lastResultBody = typeof resultData === 'string'
        ? cap(resultData, RESULT_BODY_MAX)
        : cap(JSON.stringify(resultData == null ? null : resultData), RESULT_BODY_MAX);

      try {
        const updated = await recordExecution(apollo, {
          id: agent.id,
          status: recordedStatus(visible, ok, nextStatus),
          lastResultType: resultType || null,
          lastResultBody,
          lastError: ok ? null : cap((result && result.statusText) || 'Start event failed', ERROR_MAX),
          incrementSuccess: ok ? 1 : 0,
          incrementFailure: ok ? 0 : 1,
        });
        if (updated) upsertAgent(updated);
      } catch (err) {
        // The webhook has answered; only the bookkeeping failed. Calling that
        // a failed start would offer to send an event that already went out.
        console.warn('[agentStore] could not record the start', err);
      }
      show(nextStatus);
      settleEvent(vm, {
        taskRef, agent, phase: 'start', ok, visible, again, result,
      });

      if (ok && goalId && goalDate && goalPeriod && apollo) {
        try {
          await apollo.mutate({
            mutation: MARK_GOAL_ITEM_READY_MUTATION,
            variables: { id: goalId, date: goalDate, period: goalPeriod },
          });
        } catch (err) {
          console.warn('[agentStore] markGoalItemReady failed:', err);
        }
      }

      if (ok && nextStatus === 'finished' && resultType === 'html' && typeof resultData === 'string') {
        setResult(taskRef, { type: 'html', body: cap(resultData, RESULT_BODY_MAX) });
        actions.openResultModal(taskRef);
      }

      return result;
    } catch (err) {
      console.error('[agentStore.fireStartEventIfPresent]', err);
      settleJob();
      show('failed');
      settleEvent(vm, {
        taskRef, agent, phase: 'start', ok: false, visible, again,
      });
      await recordExecution(apollo, {
        id: agent.id,
        status: visible ? 'failed' : 'idle',
        lastError: cap(err.message || 'Start event error', ERROR_MAX),
        incrementFailure: 1,
      }).catch(() => {});
      return null;
    }
  },

  /**
   * Whether an end event would actually go on the wire for this routine.
   *
   * The same three refusals `fireEndEvent` applies, readable BEFORE the call.
   * It exists because the caller has to decide whether to say anything: the
   * page used to post "All tasks complete — end event firing" and start the
   * bolt animation before dispatching, then swallow a `null` return, so a
   * routine with no end event configured — or whose run was opened by
   * "Start Task", or opened yesterday — announced a dispatch that never
   * happened and an animation that never ran.
   *
   * One owner of the rule, read twice. `fireEndEvent` keeps its own guards:
   * this is a question, not a gate, and the state can change between them.
   */
  canFireEndEvent(taskRef) {
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent || !agent.endEvent || !agent.endEvent.value) return false;
    if (!RUN_OPEN_STATUSES.includes(agent.executionStatus)) return false;
    return !!ranToday(agent);
  },

  async fireEndEvent({
    apollo, vm, taskRef, goalId,
  }) {
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent || !agent.endEvent || !agent.endEvent.value) return null;
    // An end event CLOSES a run, so it may only go out while one is open. A
    // task completed with "Start Task" — the button that means "do not run the
    // agent" — never opened one, so filling its goal-item counter must not put
    // the end event on the wire, record an execution, or touch the status of
    // the run that did happen.
    if (!RUN_OPEN_STATUSES.includes(agent.executionStatus)) return null;
    // ...and only a run TODAY's trigger opened. A run left listening yesterday
    // is history: today's ticks must not close it (a new day starts idle).
    if (!ranToday(agent)) return null;

    // Badges only for agents the user explicitly started — detected by the
    // presence of a (persisted) status like "listening". An agent that
    // auto-started on Start Task has no status, so its end event runs silently.
    // Because status is persisted, this still shows running/done after the app
    // was closed and reopened while the agent was listening.
    const visible = isStatusVisible(taskRef);
    const show = (s) => { if (visible) setStatus(taskRef, s); };

    // While the end event is in flight the badge shows "running" (not
    // "listening") — same as the start-event dispatch. If the page dies now, a
    // reopen resolves it to 'finished'.
    if (visible) setStatus(taskRef, 'running', 'finished');
    // Same background-sync safety net as the start event.
    const jobIdP = visible
      ? enqueueDispatchJob({
        taskRef, agent, event: agent.endEvent, phase: 'end', hasEnd: false, goalId,
      })
      : Promise.resolve(null);
    const settleJob = () => jobIdP.then((jid) => (jid ? settleAgentJob(jid) : null)).catch(() => {});
    // A dispatch on the wire is not a stall, so the stall verdict reads this
    // for as long as the webhook is answering (D-13).
    Vue.set(state.endInFlightByRoutineId, taskRef, true);
    try {
      const result = await dispatchEvent({
        vm, event: stripGraphqlMeta(agent.endEvent), goalId,
      });
      settleJob();
      const ok = result && (result.ok !== false);
      const resultData = result && result.data;
      const resultType = result && result.type;
      const lastResultBody = typeof resultData === 'string'
        ? cap(resultData, RESULT_BODY_MAX)
        : cap(JSON.stringify(resultData == null ? null : resultData), RESULT_BODY_MAX);

      let updated;
      try {
        updated = await recordExecution(apollo, {
          id: agent.id,
          // Silent (implicit) end-event failures don't persist a "failed" state.
          status: recordedStatus(visible, ok, 'finished'),
          lastResultType: resultType || null,
          lastResultBody,
          lastError: ok ? null : cap((result && result.statusText) || 'End event failed', ERROR_MAX),
          incrementSuccess: ok ? 1 : 0,
          incrementFailure: ok ? 0 : 1,
        });
      } catch (err) {
        // The server refuses a close that closes no open run. That refusal is
        // not a dispatch failure: booking one here would count a failure
        // against the agent and overwrite the very status the refusal exists
        // to protect. Tell the user instead of failing silently, and stop
        // short of the transcript a refused close never earned.
        console.warn('[agentStore.fireEndEvent] execution not recorded', err);
        show(ok ? 'finished' : 'failed');
        if (vm && vm.$notify) {
          vm.$notify({
            title: 'Agent run not recorded',
            text: `The end event for "${agent.name}" ran but could not be recorded`,
            group: 'notify',
            type: 'warning',
            duration: 4000,
          });
        }
        return null;
      }
      if (updated) upsertAgent(updated);
      // Leaves the badge on "Agent done" (persisted, day-scoped) as the final
      // visible state.
      show(ok ? 'finished' : 'failed');
      settleEvent(vm, {
        taskRef, agent, phase: 'end', ok, visible, result,
      });

      if (ok) {
        if (resultType === 'html' && typeof resultData === 'string') {
          const html = cap(resultData, RESULT_BODY_MAX);
          setResult(taskRef, { type: 'html', body: html });
          actions.openResultModal(taskRef);
          // Persist the transcript onto the goal item's reward so it survives an
          // app close and can be re-opened later (the transcript button); a
          // non-empty reward also signals the end event completed.
          if (goalId && !String(goalId).startsWith('temp-')) {
            apollo.mutate({
              mutation: UPDATE_GOAL_ITEM_REWARD_MUTATION,
              variables: { id: goalId, reward: html },
            }).catch((e) => console.warn('[agentStore.fireEndEvent] persist reward failed', e));
          }
        } else if (vm && vm.$notify) {
          vm.$notify({
            title: 'Agent finished',
            text: `Agent action for "${agent.name}" complete`,
            group: 'notify',
            type: 'success',
            duration: 3000,
          });
        }
      }

      return result;
    } catch (err) {
      console.error('[agentStore.fireEndEvent]', err);
      settleJob();
      show('failed');
      settleEvent(vm, {
        taskRef, agent, phase: 'end', ok: false, visible,
      });
      await recordExecution(apollo, {
        id: agent.id,
        status: visible ? 'failed' : 'idle',
        lastError: cap(err.message || 'End event error', ERROR_MAX),
        incrementFailure: 1,
      }).catch(() => {});
      return null;
    } finally {
      Vue.delete(state.endInFlightByRoutineId, taskRef);
    }
  },

  /**
   * The end event is owed for this routine's open run — the page's end rule
   * says the slot counter is full. Starts the clock the stall verdict below is
   * measured against; the rule itself stays in one owner (D-13).
   */
  markEndEventDue(taskRef) {
    markEndDue(taskRef);
  },

  /**
   * A run that stopped short of its end event.
   *
   * The end event was due `AGENT_STALL_MS` ago, nothing is on the wire, and the
   * server still has the run open today — so it will not close itself and
   * nothing is going to report it. That is the state the beta run sat in for
   * four days while the top bar said `hearing` and /agents said "live now"
   * (D-13). Derived, never stored: the only new state is the day-scoped due
   * stamp this reads.
   */
  isStalled(taskRef, at = undefined) {
    if (!taskRef || state.statusDay !== todayKey()) return false;
    const dueAt = state.endDueByRoutineId[taskRef];
    if (!dueAt) return false;
    if (state.endInFlightByRoutineId[taskRef]) return false;
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent || agent.executionStatus !== 'listening' || !ranToday(agent)) return false;
    return ((at === undefined ? now() : at) - dueAt) >= AGENT_STALL_MS;
  },

  /**
   * Put a stalled run's end event back on the wire. Deliberately the SAME
   * dispatch `fireEndEvent` performs — a second mechanism would be a second
   * owner of the close — with one extra refusal: `{{ goal_id }}` is substituted
   * from the day's goal item, which only the home screen holds, so retrying
   * from the Agents page would otherwise call a URL with the literal
   * placeholder in it.
   */
  retryStalledRun({
    apollo, vm, taskRef, goalId,
  }) {
    if (!taskRef || state.endInFlightByRoutineId[taskRef]) return Promise.resolve(null);
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent) return Promise.resolve(null);
    const value = (agent.endEvent && agent.endEvent.value) || '';
    if (!goalId && GOAL_ID_PATTERN.test(value)) {
      if (vm && vm.$notify) {
        vm.$notify({
          title: 'Retry this one from Home',
          text: `The end event for "${agent.name}" needs today's task, so tick it on the routine instead`,
          group: 'notify',
          type: 'warning',
          duration: 4000,
        });
      }
      return Promise.resolve(null);
    }
    return actions.fireEndEvent({
      apollo, vm, taskRef, goalId,
    });
  },

  /**
   * Close a stalled run without pretending it finished.
   *
   * `idle` is outside `recordAgentExecution`'s closing-status guard, so this
   * books no success and no transcript — it just stops the run being open, which
   * is what makes it disappear from "live now" and lets the next trigger start a
   * clean one. The day badge goes with it.
   */
  async cancelRun(apollo, taskRef) {
    const agent = state.agentsByTaskRef[taskRef];
    if (!agent) return false;
    try {
      const updated = await recordExecution(apollo, {
        id: agent.id,
        status: 'idle',
        lastError: 'Run cancelled — its end event never completed',
      });
      if (updated) upsertAgent(updated);
    } catch (err) {
      console.warn('[agentStore.cancelRun] could not close the run', err);
      return false;
    }
    clearEndDue(taskRef);
    clearStatus(taskRef);
    return true;
  },

  // Wipe agent badges — call on a new day so yesterday's tags don't linger.
  clearDayStatuses() {
    clearDayStatuses();
  },

  reset() {
    state.agents = [];
    state.agentsByTaskRef = {};
    state.statusByRoutineId = {};
    state.statusDay = '';
    state.endDueByRoutineId = {};
    state.endInFlightByRoutineId = {};
    state.lastResultByRoutineId = {};
    state.loading = false;
    state.error = null;
    state.resultModalRoutineId = null;
    clearDayStatuses();
  },
};

export default {
  state,
  ...actions,
  get agents() { return state.agents; },
  get agentsByTaskRef() { return state.agentsByTaskRef; },
  get statusByRoutineId() { return state.statusByRoutineId; },
  get statusDay() { return state.statusDay; },
  get endDueByRoutineId() { return state.endDueByRoutineId; },
  get lastResultByRoutineId() { return state.lastResultByRoutineId; },
  get loading() { return state.loading; },
  get error() { return state.error; },
};
