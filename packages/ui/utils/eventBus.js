import Vue from 'vue';

// Global event bus for application-wide communication
export default new Vue();

// Event constants
export const EVENTS = {
  REFETCH_DAILY_GOALS: 'refetch-daily-goals',
  TASK_CREATED: 'task-created',
  GOALS_SAVED: 'goals-saved',
  GOAL_UPDATED: 'goal-updated',
  GOAL_DELETED: 'goal-deleted',
  GOAL_ITEM_CREATED: 'goal-item-created',
  TIME_FORMAT_CHANGED: 'time-format-changed', // Added for time format preference changes
  OPEN_AI_SEARCH: 'open-ai-search',
  DASHBOARD_CACHING_STATUS: 'dashboard-caching-status', // Emitted during dashboard cache population
  ROUTINE_TICKED: 'routine-ticked', // Emitted after a routine task is ticked to trigger weekStimuli refetch
  XP_REDEEMED: 'xp-redeemed', // Emitted after a passed task is redeemed with points (refresh balance chips)
  DASHBOARD_REFRESH: 'dashboard-refresh', // Emitted when the refresh button is clicked
  AGENT_STATUS_CHANGED: 'agent:status-changed', // Emitted when an agent moves between idle/running/listening/finished/failed
  AGENT_EVENT_SETTLED: 'agent:event-settled', // Emitted once a start or end event was answered: { taskRef, name, phase, ok, implicit, again }
  AGENT_DELIVERED: 'agent:delivered', // Emitted when an agent has written its goal item's Description or Reward: { taskRef }
  AGENT_RUN_FINISHED: 'agent:run-finished', // Emitted on every open device when a run the user started is complete: { taskRef, name }
};
