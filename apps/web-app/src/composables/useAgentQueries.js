import gql from 'graphql-tag';

const AGENT_FIELDS = `
  id
  name
  email
  taskRef
  startEvent { kind value }
  endEvent { kind value }
  executionStatus
  successCount
  failureCount
  lastRunAt
  lastResultType
  lastResultBody
  lastError
  createdAt
  updatedAt
`;

/** The agent's run: the state every device shows (server `utils/agentRun.js`). */
const RUN_FIELDS = `
  run {
    day
    goalId
    visible
    phase
    startedAt
    answeredAt
    descriptionAt
    rewardAt
  }
`;

/**
 * An app can reach a phone before the server it talks to is updated, and a
 * server refuses a whole document over one field it does not know. So each
 * document that returns an agent is built twice, and `withoutRun` hands over
 * the one an older server takes.
 */
const older = new Map();
const returnsAgent = (build) => {
  const document = build(`${AGENT_FIELDS}${RUN_FIELDS}`);
  older.set(document, build(AGENT_FIELDS));
  return document;
};

/** The same document for a server that does not keep runs. */
export const withoutRun = (document) => older.get(document) || document;

export const AGENTS_QUERY = returnsAgent((fields) => gql`
  query getAgents {
    agents {
      ${fields}
    }
  }
`);

/** Only enough to tell whether any agent changed since it was last read. */
export const AGENT_CHANGES_QUERY = gql`
  query getAgentChanges {
    agents {
      id
      updatedAt
    }
  }
`;

export const AGENT_BY_TASK_REF_QUERY = returnsAgent((fields) => gql`
  query getAgentByTaskRef($taskRef: String!) {
    agentByTaskRef(taskRef: $taskRef) {
      ${fields}
    }
  }
`);

export const ADD_AGENT_MUTATION = returnsAgent((fields) => gql`
  mutation addAgent(
    $name: String!
    $taskRef: String!
    $startEvent: AgentEventConfigInput!
    $endEvent: AgentEventConfigInput
  ) {
    addAgent(name: $name, taskRef: $taskRef, startEvent: $startEvent, endEvent: $endEvent) {
      ${fields}
    }
  }
`);

export const UPDATE_AGENT_MUTATION = returnsAgent((fields) => gql`
  mutation updateAgent(
    $id: ID!
    $name: String
    $startEvent: AgentEventConfigInput
    $endEvent: AgentEventConfigInput
  ) {
    updateAgent(id: $id, name: $name, startEvent: $startEvent, endEvent: $endEvent) {
      ${fields}
    }
  }
`);

export const DELETE_AGENT_MUTATION = gql`
  mutation deleteAgent($id: ID!) {
    deleteAgent(id: $id)
  }
`;

/**
 * An event is about to be sent: 'start' opens the run, 'end' claims its end
 * event so no other device sends it too. Only for a server that keeps runs.
 */
export const BEGIN_AGENT_EVENT_MUTATION = gql`
  mutation beginAgentEvent(
    $id: ID!
    $phase: String!
    $day: String!
    $goalId: String
    $visible: Boolean
  ) {
    beginAgentEvent(id: $id, phase: $phase, day: $day, goalId: $goalId, visible: $visible) {
      ${AGENT_FIELDS}
      ${RUN_FIELDS}
    }
  }
`;

export const RECORD_AGENT_EXECUTION_MUTATION = returnsAgent((fields) => gql`
  mutation recordAgentExecution(
    $id: ID!
    $status: String!
    $lastResultType: String
    $lastResultBody: String
    $lastError: String
    $incrementSuccess: Int
    $incrementFailure: Int
  ) {
    recordAgentExecution(
      id: $id
      status: $status
      lastResultType: $lastResultType
      lastResultBody: $lastResultBody
      lastError: $lastError
      incrementSuccess: $incrementSuccess
      incrementFailure: $incrementFailure
    ) {
      ${fields}
    }
  }
`);

export const MARK_GOAL_ITEM_READY_MUTATION = gql`
  mutation markGoalItemReady($id: ID!, $date: String!, $period: String!) {
    markGoalItemReady(id: $id, date: $date, period: $period) {
      id
      status
    }
  }
`;
