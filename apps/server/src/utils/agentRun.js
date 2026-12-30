/**
 * An agent's run, kept on the agent's own document so every device reads the
 * same one.
 *
 * A run has two phases. The START event opens it; the END event is sent once
 * the routine's tasks are done. Each phase is over when the agent has DELIVERED:
 *
 *   - start: it wrote the goal item's Description (`contribution`)
 *   - end:   it wrote the goal item's Reward (`reward`)
 *
 * A webhook usually answers 200 as soon as it has queued the work, so that
 * answer alone does not end a phase when the agent was told where to write
 * (`{{ goal_id }}` in its event). An agent that was not told cannot report back
 * and is taken at its answer, as before. So is one that answers with the HTML
 * result itself.
 *
 * Everything here is pure: the agent as read, and what came in, to the fields
 * to write. The writes are in resolvers/agent.js and utils/agentRunWrites.js.
 */

/** A run that can still be moved on, by a webhook answer or an end event. */
const RUN_OPEN_STATUSES = ['running', 'listening'];

/**
 * How long one device's end event keeps the others from sending it again.
 * Shorter than the app's own bound (AGENT_SIGNAL_MS in
 * packages/ui/constants/agents.js), so a Retry it offers is never refused.
 */
const END_CLAIM_MS = 5 * 60 * 1000;

const GOAL_ID_PATTERN = /\{\{\s*goal_id\s*\}\}/;
const WEBHOOK_KINDS = ['url', 'curl'];

const toPlain = (doc) => (doc && doc.toObject ? doc.toObject() : doc);

/** Whether the event tells its agent which goal item to write to. */
const canReportBack = (event) => Boolean(event
  && WEBHOOK_KINDS.includes(event.kind)
  && GOAL_ID_PATTERN.test(event.value || ''));

/** Where a delivered start leaves the run. */
const afterStart = (agent) => (agent.endEvent ? 'listening' : 'finished');

const newRun = ({ day, goalId, visible }, phase, now) => ({
  day: day || null,
  goalId: goalId || null,
  visible: Boolean(visible),
  phase,
  startedAt: now,
  answeredAt: null,
  descriptionAt: null,
  rewardAt: null,
  counted: false,
});

/** The run once its end event is on its way. `args` fill in for a run an older app opened. */
const endingRun = (agent, args, now) => ({
  ...newRun(args, 'end', now),
  ...(agent.run ? toPlain(agent.run) : {}),
  phase: 'end',
  startedAt: now,
  answeredAt: null,
  counted: false,
});

/**
 * Why an end event may not be sent now, or '' when it may. Every device sees
 * the same open run, so without this two of them could each send it.
 */
const endRefusal = (agent, day, now) => {
  if (!agent.endEvent) return 'Agent has no end event';
  const run = agent.run;
  if (!RUN_OPEN_STATUSES.includes(agent.executionStatus) || (run && day && run.day !== day)) {
    return `Agent has no run in progress (${agent.executionStatus}) - end event ignored`;
  }
  if (!run || run.phase !== 'end') return '';
  if (run.answeredAt || now - run.startedAt < END_CLAIM_MS) return 'The end event was already sent';
  return '';
};

/**
 * The write goes through only while the run is still as it was read. A webhook
 * answer and the agent's own write often land together, and neither may be
 * decided on a state the other has just replaced.
 */
const unchangedRun = (agent) => {
  const run = agent.run || {};
  return {
    executionStatus: agent.executionStatus,
    'run.phase': run.phase || null,
    'run.startedAt': run.startedAt || null,
    'run.answeredAt': run.answeredAt || null,
    'run.descriptionAt': run.descriptionAt || null,
    'run.rewardAt': run.rewardAt || null,
  };
};

/**
 * A webhook answered (or failed, or the user cancelled): what that makes of the
 * run. Each phase is counted once, by whichever news of it came first.
 *
 * @param {Object} agent   as read, with a `run`
 * @param {Object} args    recordAgentExecution's arguments
 * @param {Date}   now
 * @returns {{status: string, run: Object, count: boolean, keepResult: boolean}|null}
 *   null when there is no run for the answer to close
 */
const answerRun = (agent, args, now) => {
  const run = agent.run;
  const { executionStatus: current } = agent;
  const failed = args.status === 'failed' || (args.status === 'idle' && args.incrementFailure > 0);
  const same = {
    status: current, run: {}, count: false, keepResult: false,
  };

  if (args.status === 'idle' && !failed) {
    return {
      ...same, status: 'idle', run: { 'run.phase': 'cancelled' }, keepResult: true,
    };
  }

  if (failed) {
    const delivered = run.phase === 'start' ? run.descriptionAt || run.rewardAt : run.rewardAt;
    // The agent did the work, so the page only lost the answer.
    if (delivered || !RUN_OPEN_STATUSES.includes(current)) return same;
    return {
      status: args.status, run: { 'run.counted': true }, count: !run.counted, keepResult: true,
    };
  }

  const sentHtml = args.lastResultType === 'html' && Boolean(args.lastResultBody);
  const answered = {
    run: { 'run.answeredAt': now, 'run.counted': true }, count: !run.counted, keepResult: true,
  };

  if (args.status === 'finished' && agent.endEvent) {
    if (run.rewardAt && current === 'finished') return { ...answered, status: 'finished' };
    if (!RUN_OPEN_STATUSES.includes(current)) return null;
    // An older app sends the end event without announcing it. Nothing will
    // tell it that the agent is still working, so its word closes the run.
    const waits = run.phase === 'end' && canReportBack(agent.endEvent) && !run.rewardAt && !sentHtml;
    return { ...answered, status: waits ? 'running' : 'finished' };
  }

  // The start answered after the run had moved past it.
  if (run.phase !== 'start') return { ...same, count: true };
  if (current === 'listening' || current === 'finished') return { ...answered, status: current };
  const waits = canReportBack(agent.startEvent) && !run.descriptionAt && !sentHtml;
  return { ...answered, status: waits ? 'running' : afterStart(agent) };
};

/**
 * The agent wrote to a goal item: what that makes of its run.
 *
 * @param {Object} agent  as read, with a `run`
 * @param {string} field  'contribution' (Description) or 'reward'
 * @param {Date}   now
 * @returns {{status: string, run: Object, count: boolean}|null} null when it changes nothing
 */
const signalRun = (agent, field, now) => {
  const run = agent.run;
  const { executionStatus: current } = agent;
  if (!run || !['start', 'end'].includes(run.phase)) return null;
  const counted = { 'run.counted': true };

  if (field === 'reward') {
    if (run.rewardAt) return null;
    return { status: 'finished', run: { 'run.rewardAt': now, ...counted }, count: !run.counted };
  }
  if (run.phase !== 'start' || run.descriptionAt) return null;
  return {
    status: current === 'finished' ? current : afterStart(agent),
    run: { 'run.descriptionAt': now, ...counted },
    count: !run.counted,
  };
};

module.exports = {
  RUN_OPEN_STATUSES,
  END_CLAIM_MS,
  canReportBack,
  newRun,
  endingRun,
  endRefusal,
  unchangedRun,
  answerRun,
  signalRun,
};
