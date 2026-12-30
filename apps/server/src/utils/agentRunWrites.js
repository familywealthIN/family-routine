const { AgentModel } = require('../schema/AgentSchema');
const ApiError = require('./ApiError');
const { unchangedRun, signalRun } = require('./agentRun');

/** How often a write is decided again when the run changed under it. */
const ATTEMPTS = 4;

/**
 * Decide on an agent's run as it is, and write only if it still is.
 *
 * @param {Object}   filter  the agent's `_id` and `email`
 * @param {Object}   first   the agent as already read, or null
 * @param {Function} decide  gets the agent; returns the update, or null to leave it
 * @returns {Promise<Object|null>} the agent as it stands
 */
async function updateAgentRun(filter, first, decide) {
  let agent = first;
  for (let i = 0; i < ATTEMPTS && agent; i += 1) {
    const update = decide(agent);
    if (!update) return agent;
    // eslint-disable-next-line no-await-in-loop
    const updated = await AgentModel.findOneAndUpdate(
      { ...filter, ...unchangedRun(agent) }, update, { new: true },
    ).exec();
    if (updated) return updated;
    // eslint-disable-next-line no-await-in-loop
    agent = await AgentModel.findOne(filter).exec();
  }
  if (!agent) return null;
  throw new ApiError(409, '409:The agent run kept changing - try again');
}

/**
 * A request from the app itself. Browsers and the mobile web views put an
 * Origin on every POST; an agent (curl, a workflow server, MCP) sends none.
 */
const isFromApp = (context) => Boolean(context && context.headers && context.headers.origin);

/**
 * A goal item's Description or Reward was written: if that is its agent
 * delivering, move the run on. Never throws, because the text is saved either
 * way and a run that did not move is not a reason to refuse it.
 *
 * The Description is also the user's own notes, so one typed in the app says
 * nothing about the agent. The Reward has no editor: the app writes it only
 * when it saves the result an end event answered with.
 *
 * @param {Object} context  the request
 * @param {Object} written
 * @param {string} written.email
 * @param {Object} written.goal   the document the item is in ({ date, period })
 * @param {Object} written.item   the item as saved
 * @param {string} written.field  'contribution' or 'reward'
 */
async function signalAgentDelivery(context, {
  email, goal, item, field,
}) {
  try {
    if (!goal || !item || !String(item[field] || '').trim()) return;
    if (field === 'contribution' && isFromApp(context)) return;

    // The item the agent was given, or any of the routine's items that day: an
    // agent that looks its item up itself may well pick another one.
    const targets = [{ 'run.goalId': String(item.id) }];
    if (item.taskRef && goal.period === 'day') {
      targets.push({ taskRef: item.taskRef, 'run.day': goal.date });
    }
    const agents = await AgentModel.find({ email, $or: targets }).exec();
    const now = new Date();
    await Promise.all(agents.map((agent) => updateAgentRun(
      // eslint-disable-next-line no-underscore-dangle
      { _id: agent._id, email }, agent, (current) => {
        const next = signalRun(current, field, now);
        if (!next) return null;
        const failed = ['failed', 'idle'].includes(current.executionStatus);
        return {
          $set: {
            executionStatus: next.status,
            ...next.run,
            ...(failed ? { lastError: '' } : {}),
          },
          ...(next.count ? { $inc: { successCount: 1 } } : {}),
        };
      },
    )));
  } catch (error) {
    console.error('[agentRun] a delivery was not recorded', error.message);
  }
}

module.exports = { updateAgentRun, signalAgentDelivery, isFromApp };
