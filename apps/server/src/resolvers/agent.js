const {
  GraphQLID,
  GraphQLInt,
  GraphQLString,
  GraphQLList,
  GraphQLNonNull,
  GraphQLBoolean,
} = require('graphql');

const {
  AgentModel,
  AgentType,
  AgentEventConfigInput,
  RESULT_BODY_MAX,
  ERROR_MAX,
} = require('../schema/AgentSchema');
const getEmailfromSession = require('../utils/getEmailfromSession');
const ApiError = require('../utils/ApiError');
const {
  RUN_OPEN_STATUSES,
  newRun,
  endingRun,
  endRefusal,
  answerRun,
} = require('../utils/agentRun');
const { updateAgentRun } = require('../utils/agentRunWrites');

const cap = (value, max) => {
  if (typeof value !== 'string') return value;
  return value.length > max ? value.slice(0, max) : value;
};

// A run is open from the moment a start event is dispatched until an end event
// closes it. 'finished' closes a run, so it may only be recorded against a run
// that was actually opened — an agent with no end event is the one exception,
// there the start dispatch is the whole run and closes it itself.
const CLOSING_STATUS = 'finished';

const noRunToClose = (agent) => new ApiError(409, `409:Agent has no run in progress (${agent.executionStatus})`
  + ' - end event ignored');

/** What recordAgentExecution was told about the result, trimmed to fit. */
const resultFields = (args) => {
  const set = {};
  if (args.lastResultType !== undefined) set.lastResultType = args.lastResultType;
  if (args.lastResultBody !== undefined) {
    set.lastResultBody = cap(args.lastResultBody, RESULT_BODY_MAX);
  }
  if (args.lastError !== undefined) {
    set.lastError = cap(args.lastError, ERROR_MAX);
  }
  return set;
};

const countFields = (args) => {
  const inc = {};
  if (args.incrementSuccess) inc.successCount = args.incrementSuccess;
  if (args.incrementFailure) inc.failureCount = args.incrementFailure;
  return inc;
};

const withCounts = (set, inc) => (Object.keys(inc).length ? { $set: set, $inc: inc } : { $set: set });

const query = {
  agents: {
    type: GraphQLList(AgentType),
    resolve: (root, args, context) => {
      const email = getEmailfromSession(context);
      return AgentModel.find({ email }).exec();
    },
  },
  agentByTaskRef: {
    type: AgentType,
    args: {
      taskRef: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: (root, args, context) => {
      const email = getEmailfromSession(context);
      return AgentModel.findOne({ email, taskRef: args.taskRef }).exec();
    },
  },
  agent: {
    type: AgentType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
    },
    resolve: (root, args, context) => {
      const email = getEmailfromSession(context);
      return AgentModel.findOne({ _id: args.id, email }).exec();
    },
  },
};

const mutation = {
  addAgent: {
    type: AgentType,
    args: {
      name: { type: GraphQLNonNull(GraphQLString) },
      taskRef: { type: GraphQLNonNull(GraphQLString) },
      startEvent: { type: GraphQLNonNull(AgentEventConfigInput) },
      endEvent: { type: AgentEventConfigInput },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const agent = new AgentModel({
        name: args.name,
        email,
        taskRef: args.taskRef,
        startEvent: args.startEvent,
        endEvent: args.endEvent || null,
      });
      try {
        return await agent.save();
      } catch (error) {
        if (error.code === 11000) {
          throw new Error('An agent already exists for this routine');
        }
        throw error;
      }
    },
  },
  updateAgent: {
    type: AgentType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      name: { type: GraphQLString },
      startEvent: { type: AgentEventConfigInput },
      endEvent: { type: AgentEventConfigInput },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const existing = await AgentModel.findOne({ _id: args.id, email }).exec();
      if (!existing) throw new Error('Agent not found');
      if (typeof args.name === 'string') existing.name = args.name;
      if (args.startEvent) existing.startEvent = args.startEvent;
      if (args.endEvent !== undefined) existing.endEvent = args.endEvent || null;
      return existing.save();
    },
  },
  deleteAgent: {
    type: GraphQLBoolean,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const result = await AgentModel.findOneAndRemove({ _id: args.id, email }).exec();
      return Boolean(result);
    },
  },
  /**
   * An event is about to be sent. Called before its webhook, so every device
   * shows the run from the first moment, and so that only one of them sends the
   * end event: the others are refused with a 409.
   */
  beginAgentEvent: {
    type: AgentType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      phase: { type: GraphQLNonNull(GraphQLString) },
      day: { type: GraphQLNonNull(GraphQLString) },
      goalId: { type: GraphQLString },
      visible: { type: GraphQLBoolean },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const filter = { _id: args.id, email };
      const now = new Date();

      if (args.phase === 'start') {
        return AgentModel.findOneAndUpdate(
          filter,
          { $set: { executionStatus: 'running', lastRunAt: now, run: newRun(args, 'start', now) } },
          { new: true },
        ).exec();
      }
      if (args.phase !== 'end') throw new ApiError(400, '400:Unknown agent event');

      return updateAgentRun(filter, await AgentModel.findOne(filter).exec(), (agent) => {
        const refusal = endRefusal(agent, args.day, now);
        if (refusal) throw new ApiError(409, `409:${refusal}`);
        return { $set: { executionStatus: 'running', run: endingRun(agent, args, now) } };
      });
    },
  },
  recordAgentExecution: {
    type: AgentType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      status: { type: GraphQLNonNull(GraphQLString) },
      lastResultType: { type: GraphQLString },
      lastResultBody: { type: GraphQLString },
      lastError: { type: GraphQLString },
      incrementSuccess: { type: GraphQLInt },
      incrementFailure: { type: GraphQLInt },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const now = new Date();
      const counts = countFields(args);

      // An app that predates `run` opens one with a bare 'running': the run on
      // the document is an earlier one, and says nothing about this.
      const opens = args.status === 'running';
      const agent = opens ? null : await AgentModel.findOne({ _id: args.id, email }).exec();
      if (agent && agent.run) {
        return updateAgentRun({ _id: args.id, email }, agent, (current) => {
          const next = answerRun(current, args, now);
          if (!next) throw noRunToClose(current);
          const set = {
            ...(next.status !== current.executionStatus ? { executionStatus: next.status } : {}),
            ...next.run,
            ...(next.keepResult ? { lastRunAt: now, ...resultFields(args) } : {}),
          };
          const inc = next.count ? counts : {};
          if (!Object.keys(set).length && !Object.keys(inc).length) return null;
          return withCounts(set, inc);
        });
      }

      const set = { executionStatus: args.status, lastRunAt: now, ...resultFields(args) };
      if (opens) set.run = null;
      const update = withCounts(set, counts);
      // Guard the close atomically, the same way redeemRoutineItem guards a
      // double-redeem: two end-event records racing must not both be accepted,
      // or one run logs two successes.
      const filter = { _id: args.id, email };
      if (args.status === CLOSING_STATUS) {
        filter.$or = [
          { executionStatus: { $in: RUN_OPEN_STATUSES } },
          { endEvent: null },
        ];
      }
      const updated = await AgentModel.findOneAndUpdate(
        filter,
        update,
        { new: true },
      ).exec();
      if (!updated && args.status === CLOSING_STATUS) {
        // Tell the difference between "not your agent" (stay null, as before)
        // and a refused close, so an end event that fired without a run says so
        // instead of quietly logging a success.
        const existing = await AgentModel.findOne({ _id: args.id, email }).exec();
        if (existing) throw noRunToClose(existing);
      }
      return updated;
    },
  },
};

module.exports = { query, mutation };
