/* eslint-env jest */
const {
  AGENT_SIGNAL_MS, agentStatusKey, agentRunStatus, agentLifecycle, ranToday, agentTotals,
} = require('./agents');

describe('agent status is only about today\'s trigger', () => {
  const NOW = new Date(2026, 9, 5, 10, 0, 0);
  const today = new Date(2026, 9, 5, 8, 30, 0);
  const yesterday = new Date(2026, 9, 4, 23, 50, 0);

  it('reads ms-epoch strings, ISO strings and Dates', () => {
    expect(ranToday({ lastRunAt: String(today.getTime()) }, NOW)).toBe(true);
    expect(ranToday({ lastRunAt: today.toISOString() }, NOW)).toBe(true);
    expect(ranToday({ lastRunAt: today }, NOW)).toBe(true);
    expect(ranToday({ lastRunAt: String(yesterday.getTime()) }, NOW)).toBe(false);
    expect(ranToday({}, NOW)).toBe(false);
  });

  it('keeps today\'s status', () => {
    expect(agentStatusKey({ executionStatus: 'listening', lastRunAt: String(today.getTime()) }, NOW))
      .toBe('listening');
  });

  it('resets yesterday\'s status to idle', () => {
    ['running', 'listening', 'finished', 'failed'].forEach((status) => {
      expect(agentStatusKey({ executionStatus: status, lastRunAt: String(yesterday.getTime()) }, NOW))
        .toBe('idle');
    });
  });

  it('counts only today\'s live runs', () => {
    const agents = [
      { executionStatus: 'listening', lastRunAt: String(today.getTime()) },
      { executionStatus: 'listening', lastRunAt: String(yesterday.getTime()) },
    ];
    expect(agentTotals(agents, NOW).live).toBe(1);
  });

  // D-13. The store decides a listening run has stalled (its end event was due
  // and never completed) and flags the document; a run going nowhere must stop
  // reading as live, which is what "3 live now" claimed for four days.
  it('reads a flagged listening run as stalled, and not as live', () => {
    const stalled = { executionStatus: 'listening', lastRunAt: String(today.getTime()), stalled: true };
    expect(agentStatusKey(stalled, NOW)).toBe('stalled');
    expect(agentTotals([stalled], NOW).live).toBe(0);
  });

  it('only lets a listening run stall — every other status is in flight or terminal', () => {
    ['running', 'finished', 'failed', 'idle'].forEach((status) => {
      const agent = { executionStatus: status, lastRunAt: String(today.getTime()), stalled: true };
      expect(agentStatusKey(agent, NOW)).toBe(status);
    });
  });
});

/**
 * The run is on the agent's document, so every device reads the same one. An
 * agent reports by writing the goal item; one that never does must not leave
 * the run open for good.
 */
describe('a run the agent reports back on', () => {
  const NOW = new Date(2026, 11, 30, 10, 0, 0);
  const DAY = '30-12-2026';
  const ago = (ms) => String(NOW.getTime() - ms);
  const EVENT = { kind: 'url', value: 'https://hooks.test?goal={{ goal_id }}' };
  const agent = (run, over = {}) => ({
    startEvent: EVENT,
    endEvent: EVENT,
    executionStatus: 'running',
    lastRunAt: ago(0),
    run: {
      day: DAY, phase: 'start', startedAt: ago(60 * 1000), answeredAt: null, ...run,
    },
    ...over,
  });

  it('belongs to the day it was started for, whatever the clock says', () => {
    expect(ranToday(agent(), NOW)).toBe(true);
    expect(ranToday(agent({ day: '29-12-2026' }), NOW)).toBe(false);
    expect(agentStatusKey(agent({ day: '29-12-2026' }), NOW)).toBe('idle');
  });

  it('is running while the agent works, however soon its webhook answered', () => {
    expect(agentRunStatus(agent({ answeredAt: ago(1000) }), NOW)).toBe('running');
    expect(agentTotals([agent({ answeredAt: ago(1000) })], NOW).live).toBe(1);
  });

  it('moves on when the agent never reports', () => {
    const late = { startedAt: ago(AGENT_SIGNAL_MS), answeredAt: ago(AGENT_SIGNAL_MS) };
    expect(agentRunStatus(agent(late), NOW)).toBe('listening');
    expect(agentRunStatus(agent(late, { endEvent: null }), NOW)).toBe('finished');
    expect(agentRunStatus(agent({ ...late, phase: 'end' }), NOW)).toBe('finished');
  });

  it('has stalled when nothing ever answered its end event', () => {
    expect(agentRunStatus(agent({ phase: 'end', startedAt: ago(AGENT_SIGNAL_MS) }), NOW)).toBe('stalled');
    expect(agentStatusKey(agent({ phase: 'end', startedAt: ago(AGENT_SIGNAL_MS) }), NOW)).toBe('stalled');
  });

  it('is left as it is when the server says anything but running', () => {
    ['idle', 'listening', 'finished', 'failed'].forEach((executionStatus) => {
      const old = agent({ startedAt: ago(AGENT_SIGNAL_MS * 9) }, { executionStatus });
      expect(agentRunStatus(old, NOW)).toBe(executionStatus);
    });
  });

  it('draws the end event as the step that is running, or that failed', () => {
    const at = (status, phase) => agentLifecycle(status, phase).map((step) => step.icon);
    expect(at('running', 'end')).toEqual(['check', 'check', 'check', 'flag']);
    expect(at('failed', 'end')).toEqual(['check', 'check', 'check', 'close']);
    expect(at('running')).toEqual(['check', 'autorenew', 'hearing', 'flag']);
    expect(agentLifecycle('running', 'end')[3].breathing).toBe(true);
    expect(agentLifecycle('failed', 'end')[3].breathing).toBe(false);
  });
});
