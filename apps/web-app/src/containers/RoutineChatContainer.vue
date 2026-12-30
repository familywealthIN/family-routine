<template>
  <div class="routine-chat-container">
    <routine-chat-thread
      ref="thread"
      :messages="displayMessages"
      :goal-items="goalItems"
      :routine-name="routineName"
      :typing="typing"
      :quick-replies="quickReplies"
      @toggle-item="$emit('toggle-item', $event)"
      @add-proposals="addProposals"
      @quick-reply="onQuickReply"
      @toggle-brief="toggleBrief"
      @add-brief-step="addBriefStep"
    />
  </div>
</template>

<script>
import moment from 'moment';
import RoutineChatThread from '@routine-notes/ui/organisms/RoutineChatThread/RoutineChatThread.vue';
import { getCachedDashboard, filterAreaProjectTags, isCacheValid } from '../utils/dashboardCache';
import { ensureTagContext } from '../composables/useDashboardCaching';
import {
  buildBriefBlocks,
  briefSubline,
  briefQuickReplyIntent,
  buildRecapReply,
  buildPlanReply,
} from '../utils/routineBrief';
import { TICK_STIMULUS } from '../utils/routineFocusModel';
import {
  ROUTINE_CHAT_QUERY,
  SEND_ROUTINE_CHAT_MUTATION,
  POST_ROUTINE_CHAT_EVENT_MUTATION,
  MARK_ROUTINE_CHAT_ADDED_MUTATION,
  REVISE_ROUTINE_CHAT_REPLY_MUTATION,
  ROUTINE_INSIGHT_MUTATION,
} from '../composables/graphql/chatQueries';
import { UPDATE_GOAL_ITEM_FIELDS_MUTATION } from '../composables/graphql/goalItemQueries';
import { MARK_GOAL_ITEM_MISSED_MUTATION } from '../composables/useGoalMutations';

/** Client-only messages (the brief, a brief quick reply) are never persisted. */
/**
 * The one chip that is an affordance rather than a question. Named so the
 * handler and the list cannot drift apart.
 */
const ADD_TASK_CHIP = 'Add a task';

/** A routine's `area:`/`project:` tags, each once, in the order it lists them. */
const contextTagsOf = (routine) => [
  ...new Set(filterAreaProjectTags((routine && routine.tags) || [])),
];

/**
 * Offered once the routine's agent has today's result. The server answers it
 * without the model (`chatApi.asksToRunAgent`), so the words must match there.
 */
const RUN_AGENT_CHIP = 'Run the agent again';

/** Agent stages with a result the user may want redone. */
const AGENT_DONE_STAGES = ['finished', 'failed'];

const LOCAL_PREFIX = 'local-';
const isLocal = (id) => String(id || '').indexOf(LOCAL_PREFIX) === 0;

/**
 * Routine chat data layer.
 *
 * Owns the thread for ONE routine on ONE day, the model call (server-side, on
 * OpenRouter's free tier) and the goal-item writes a reply asks for. The page
 * above it owns the routine itself — it hands down the focused routine and its
 * checklist and calls `postEvent()` when something happens worth logging in
 * the thread (routine ticked, item checked, agent started).
 *
 * Goal-item CRUD lives here rather than in the page because the intents that
 * trigger it are a property of the conversation: an "add …" turn has to attach
 * the ids it created back onto its own reply bubble so that bubble can render
 * them as live checkboxes.
 *
 * It also owns the "Before you start" brief (design handoff § "Areas and
 * projects live in chat"): one block per `area:`/`project:` tag on the focused
 * routine, read out of the `DASHBOARD_CACHE:<tag>` entries that
 * `composables/useDashboardCaching` fills in once a day. The brief is pinned as
 * the thread's first message (`kind: 'brief'`), and its two quick replies —
 * "What did I do last time?" and "Plan from next steps" — are answered from
 * that same cache instead of being sent to the model.
 *
 * That daily sweep only covers routines the user opted into AI Search, so on
 * its own it leaves most tagged routines with no card — narrower than the
 * Areas/Projects pages the card replaced. So when a routine becomes the focused
 * one and a tag of its has no fresh entry, this container asks for that tag's
 * context THEN, via `ensureTagContext` — on demand, once per tag per session,
 * into the same store with the same 24h TTL. The sweep is untouched; this is
 * the fallback for everything it does not reach.
 */
export default {
  name: 'RoutineChatContainer',
  components: { RoutineChatThread },
  props: {
    /** DD-MM-YYYY */
    date: { type: String, required: true },
    /** The focused routine: { id, name, time, points, stimulus, ticked, passed, isCurrent } */
    routine: { type: Object, default: null },
    endTime: { type: String, default: '' },
    statusLabel: { type: String, default: '' },
    /** This routine's day goal items. */
    goalItems: { type: Array, default: () => [] },
    /** { D, K, G } percentages. */
    scores: { type: Object, default: () => ({ D: 0, K: 0, G: 0 }) },
    /**
     * The viewed day is behind today. The brief does not render on a past day —
     * nothing can be added to a past checklist, so an Add pill there is a lie.
     */
    isPastDay: { type: Boolean, default: false },
    /**
     * The thread sits in the same scroller as the focus card's checklist (the
     * phone). Opening a routine there must show its checklist, not the bottom
     * of its chat.
     */
    sharedScroller: { type: Boolean, default: false },
    /**
     * The routines one swipe away (left and right). Their threads are read into
     * the Apollo cache ahead of the swipe, so the card that slides in shows its
     * chat at once instead of the previous routine's until the network answers.
     */
    neighbourRefs: { type: Array, default: () => [] },
    /**
     * The focused routine's agent: `{ name, stage }`, where `stage` is today's
     * Home badge stage, or `closed` / `no_points` when no run can go out. null
     * when the routine has no agent. The page owns the agent; a `run_agent`
     * turn is handed back to it as `run-agent`.
     */
    agent: { type: Object, default: null },
  },
  data() {
    return {
      /** `${date}|${taskRef}` + length of the last thread load, to tell a new message from a switch. */
      loadedThread: { key: '', count: 0 },
      /**
       * Set only by a chat action the USER took (sending, or accepting
       * proposals), and cleared by the next thread load.
       *
       * On the phone the thread shares one scroller with the checklist, so
       * scrolling the newest message into view scrolls the checklist off screen.
       * That is right after you type something and wrong after you tick a task —
       * ticking posts a system event, which is a new message too, and it was
       * yanking the user from the checklist down into the chat mid-list.
       */
      userScrollIntent: false,
      chatMessages: [],
      typing: false,
      sending: false,
      /**
       * taskRef -> open. Absent means collapsed: the brief starts minimised so
       * the thread leads with the conversation, and a tap on its header opens it.
       */
      briefOpen: {},
      /**
       * `${taskRef}|${exact step text}` for steps added in this session. The
       * checklist itself is the other half of the answer (see `isStepAdded`) —
       * this half covers the window before the goals query catches up.
       */
      addedSteps: {},
      /** Brief quick-reply turns. Client-only: there is no mutation for them. */
      localMessages: [],
      /**
       * tag -> `'pending'` while its on-demand context run is in flight,
       * `'settled'` once it has finished either way.
       *
       * Two jobs. It is the per-tag "already asked" ledger, kept across routine
       * switches so two routines sharing `area:health` cost one run. And
       * because localStorage is not reactive, touching it is what makes
       * `briefBlocks` recompute when a run writes its entry.
       */
      contextRuns: {},
    };
  },
  apollo: {
    chatMessages: {
      query: ROUTINE_CHAT_QUERY,
      fetchPolicy: 'cache-and-network',
      variables() {
        return { date: this.date, taskRef: this.taskRef };
      },
      skip() {
        return !this.$root.$data.email || !this.taskRef;
      },
      update(data) {
        return data.routineChat || [];
      },
      error(error) {
        console.error('[RoutineChat] query error:', error);
      },
    },
  },
  computed: {
    neighbourKey() {
      return `${this.date}|${this.neighbourRefs.join(',')}`;
    },
    taskRef() {
      return (this.routine && this.routine.id) || '';
    },
    routineName() {
      return (this.routine && this.routine.name) || 'this routine';
    },
    doneCount() {
      return this.goalItems.filter((item) => item && item.isComplete).length;
    },
    openItems() {
      return this.goalItems.filter((item) => item && !item.isComplete);
    },
    // --- "Before you start" ------------------------------------------------
    /** The focused routine's `area:`/`project:` tags, in the order it lists them. */
    contextTags() {
      return contextTagsOf(this.routine);
    },
    /**
     * One block per tag that has something cached, plus a head-only block for
     * any tag whose on-demand run is still out. Reading localStorage is the
     * container's job: the organism takes the finished blocks as props.
     */
    briefBlocks() {
      if (this.isPastDay || !this.contextTags.length) return [];
      const runs = this.contextRuns;
      const entries = this.contextTags.map((tag) => {
        const cached = getCachedDashboard(tag);
        // `pending: false` with nothing cached is dropped by buildBriefBlocks —
        // so a settled-with-nothing tag and a failed one both render no block.
        return cached ? { tag, ...cached } : { tag, pending: runs[tag] === 'pending' };
      });
      return buildBriefBlocks(entries, { isAdded: this.isStepAdded });
    },
    /**
     * The blocks that actually carry context. A pending block has a breadcrumb
     * and nothing else, so it must not make the two data-backed quick replies
     * offer to read something that is not there yet.
     */
    briefDataBlocks() {
      return this.briefBlocks.filter((block) => !block.pending);
    },
    briefMessage() {
      if (!this.briefBlocks.length) return null;
      return {
        id: `${LOCAL_PREFIX}brief`,
        from: 'routine',
        kind: 'brief',
        blocks: this.briefBlocks,
        subline: briefSubline(this.briefBlocks),
        open: !!this.briefOpen[this.taskRef],
      };
    },

    displayMessages() {
      const stored = Array.isArray(this.chatMessages) ? this.chatMessages : [];
      // No synthesised opening line. It restated what the focus card's own
      // status row already shows (routine, time range, "x of y done", time
      // left) and then offered to break the first open item down unprompted.
      // The "Break it down" quick reply still offers that on demand.
      return [
        ...(this.briefMessage ? [this.briefMessage] : []),
        ...stored,
        ...this.localMessages,
      ];
    },
    quickReplies() {
      // The chips send chat turns, so they follow the composer: both stay shut
      // until the routine is checked off (RoutineFocus.chatDisabled). Offering
      // them next to a disabled composer would just be a way around it.
      if (!(this.routine && this.routine.ticked)) return [];
      // The last reply's own follow-ups come first: they are about what was
      // just said ("Protect Thursdays", "Break down the pricing page"), which is
      // what keeps a conversation going instead of resetting it every turn.
      const offered = this.offeredFollowUps();
      // A day that is over takes no new tasks, so it does not offer one.
      const addTask = this.isPastDay ? [] : [ADD_TASK_CHIP];
      if (offered.length) return [...offered, ...addTask];
      const chips = [];
      // An agent with today's result leads: what it made is the likeliest thing
      // to talk about, and redoing it is one tap.
      if (this.agent && AGENT_DONE_STAGES.includes(this.agent.stage)) chips.push(RUN_AGENT_CHIP);
      if (this.openItems.length) chips.push('Break it down');
      if (this.briefDataBlocks.length) {
        chips.push('What did I do last time?');
        chips.push('Plan from next steps');
      }
      chips.push('How am I doing?');
      chips.push('How was my week?');
      return [...chips, ...addTask];
    },
    /** What the model is told about the routine the user is looking at. */
    chatContext() {
      if (!this.routine) return null;
      return {
        routineName: this.routineName,
        routineTime: this.routine.time || '',
        routineEnd: this.endTime,
        routineStatus: this.statusLabel,
        // What a tick CREDITS, not the routine's label: handing the model the
        // label had it answering "earning +10 Geniuses" about a tick that moved
        // Discipline, against a drawer reading G 0% (D-02).
        stimulus: TICK_STIMULUS,
        points: Math.round(this.routine.points || 0),
        ticked: !!this.routine.ticked,
        doneCount: this.doneCount,
        totalCount: this.goalItems.length,
        scoreD: Math.round(this.scores.D || 0),
        scoreK: Math.round(this.scores.K || 0),
        scoreG: Math.round(this.scores.G || 0),
        // The area/project description + next steps, so "what's next on the
        // project?" is answered from the project, not guessed into new tasks.
        brief: this.insightBrief(),
        // So "run it again" and "that result is wrong" can be answered.
        agentName: (this.agent && this.agent.name) || null,
        agentStage: (this.agent && this.agent.stage) || null,
        items: this.goalItems.map((item) => ({
          id: String(item.id),
          body: item.body,
          isComplete: !!item.isComplete,
        })),
      };
    },
  },
  watch: {
    neighbourKey: {
      handler() {
        this.prefetchNeighbourThreads();
      },
      immediate: true,
    },
    // A new message must land in view. On the phone the thread shares the focus
    // card's scroller (the card handles it); in the tablet/desktop chat pane the
    // scroller is this container's own ancestor, so find it and pin it down.
    chatMessages(messages) {
      this.onMessagesLoaded(messages);
    },
    typing(active) {
      if (active) this.scrollIntoView();
    },
    // A brief quick-reply turn is client-only, so it belongs to the thread it
    // was asked in. Switching routine or day must not carry it across.
    taskRef() {
      this.localMessages = [];
    },
    date() {
      this.localMessages = [];
    },
    // A routine becoming the focused one is what buys its tags' context. The
    // ledger is NOT reset here: the point of keeping it is that focusing a
    // second routine with the same tag costs nothing.
    contextTags: {
      handler() {
        this.ensureBriefContext();
      },
      immediate: true,
    },
    // Coming back from a past day, where the brief deliberately does not render.
    isPastDay(past) {
      if (!past) this.ensureBriefContext();
    },
  },
  methods: {
    /**
     * Warm the cache with the swipe neighbours' threads, once per routine per
     * day. `cache-first`: a thread already read is not fetched again here — the
     * focused query's own `cache-and-network` refreshes it when it arrives.
     */
    prefetchNeighbourThreads() {
      if (!this.$root || !this.$root.$data.email || !this.$apollo) return;
      if (!this.prefetchedThreads) this.prefetchedThreads = new Set();
      this.neighbourRefs.forEach((ref) => {
        if (!ref || ref === this.taskRef) return;
        const key = `${this.date}|${ref}`;
        if (this.prefetchedThreads.has(key)) return;
        this.prefetchedThreads.add(key);
        this.$apollo.query({
          query: ROUTINE_CHAT_QUERY,
          variables: { date: this.date, taskRef: ref },
          fetchPolicy: 'cache-first',
        }).catch(() => {
          // A failed warm-up just means the swipe loads it the normal way.
          this.prefetchedThreads.delete(key);
        });
      });
    },
    /**
     * The follow-ups the latest reply offered, when it is still the latest
     * thing in the thread. A client-only turn (a brief answer) after it means
     * the conversation has moved on, so its chips would be stale.
     */
    offeredFollowUps() {
      if ((this.localMessages || []).length) return [];
      const stored = Array.isArray(this.chatMessages) ? this.chatMessages : [];
      const last = stored[stored.length - 1];
      if (!last || last.from !== 'routine' || last.kind !== 'text') return [];
      return (Array.isArray(last.suggestions) ? last.suggestions : [])
        .filter((chip) => typeof chip === 'string' && chip.trim() && chip !== ADD_TASK_CHIP)
        .slice(0, 3);
    },
    /** The area/project context the brief already caches, as plain text. */
    insightBrief(tags = this.contextTags) {
      return tags.map((tag) => {
        const cached = getCachedDashboard(tag);
        if (!cached) return '';
        return [`[${tag}]`, cached.description, cached.nextSteps && `Next steps:\n${cached.nextSteps}`]
          .filter(Boolean).join('\n');
      }).filter(Boolean).join('\n\n');
    },
    /**
     * The tick on the user's own clock: the time it happened, when the window
     * closes and the minutes still left in it. The server only knows UTC and
     * does not know where the window ends.
     */
    tickMoment(now = new Date(), windowEnd = this.endTime) {
      const pad = (n) => String(n).padStart(2, '0');
      const tickedAt = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const end = /^(\d{1,2}):(\d{2})$/.exec(String(windowEnd || ''));
      if (!end) return { tickedAt, windowEnd: null, minutesLeft: null };
      let left = (Number(end[1]) * 60 + Number(end[2])) - (now.getHours() * 60 + now.getMinutes());
      if (left < -12 * 60) left += 24 * 60; // a window that closes after midnight
      return { tickedAt, windowEnd, minutesLeft: Math.max(0, left) };
    },
    /**
     * Ticking the routine is what opens the chat; the routine answers "how do I
     * improve this?" straight away, as its coach card.
     *
     * The page calls this once the server has SAVED a tick or a redeem. It used
     * to be a watcher on the routine turning ticked, but a routine is one cache
     * entity shared by every day: opening an unticked today after a ticked
     * yesterday looked like a tick, and wrote a card counting a day that was
     * not done yet. The card is written once per day, so it stayed wrong.
     *
     * @param {Object} [p.routine] the ticked routine; the user may have swiped on.
     */
    async requestInsight({ routine = this.routine, date = this.date, endTime = this.endTime } = {}) {
      const taskRef = (routine && routine.id) || '';
      if (!taskRef || (this.isPastDay && date === this.date)) return;
      const key = `${date}|${taskRef}`;
      if (!this.insightsInFlight) this.insightsInFlight = new Set();
      if (this.insightsInFlight.has(key)) return;
      this.insightsInFlight.add(key);
      const inView = () => taskRef === this.taskRef && date === this.date;
      const showTyping = inView();
      if (showTyping) this.typing = true;
      try {
        await this.$apollo.mutate({
          mutation: ROUTINE_INSIGHT_MUTATION,
          variables: {
            date,
            taskRef,
            routineName: routine.name || 'this routine',
            brief: this.insightBrief(contextTagsOf(routine)),
            ...this.tickMoment(new Date(), endTime),
          },
        });
        if (inView()) this.refetch();
      } catch (error) {
        // Optional extra: the chat is open and usable without it.
        console.warn('[RoutineChat] routine insight failed:', error);
      } finally {
        this.insightsInFlight.delete(key);
        if (showTyping) this.typing = false;
      }
    },
    /** Re-read the thread from the network. Resolves when the read settles. */
    refetch() {
      const query = this.$apollo.queries.chatMessages;
      if (query && !query.skip) return query.refetch();
      return Promise.resolve();
    },

    /**
     * Decide what a (re)load of `chatMessages` does to the scroller.
     *
     * A new message in the open thread lands in view. A thread switch (another
     * routine or day, or the first load) is not a new message: in the chat pane
     * it opens at the latest message, but in a scroller shared with the
     * checklist it opens at the top, where the checklist is. A cache-and-network
     * re-read of the same thread with nothing new does not move anything.
     */
    onMessagesLoaded(messages) {
      const key = `${this.date}|${this.taskRef}`;
      const count = (messages || []).length;
      const previous = this.loadedThread;
      const intended = this.userScrollIntent;
      this.loadedThread = { key, count };
      this.userScrollIntent = false;
      if (key !== previous.key) {
        this.scrollIntoView(this.sharedScroller ? 'top' : 'bottom');
      } else if (count > previous.count && (!this.sharedScroller || intended)) {
        // A new message only pulls a SHARED scroller down when the user was the
        // one talking. Ticking a task posts an event, and following that event
        // would scroll the checklist they are still working through off screen.
        this.scrollIntoView();
      }
    },

    scrollIntoView(edge = 'bottom') {
      this.$nextTick(() => setTimeout(() => {
        let node = this.$el && this.$el.parentElement;
        while (node) {
          if (node.scrollHeight > node.clientHeight + 1) {
            node.scrollTop = edge === 'top' ? 0 : node.scrollHeight;
            return;
          }
          node = node.parentElement;
        }
      }, 30));
    },

    /**
     * Log a system event into the thread. Called by the page the moment the
     * underlying mutation succeeds, so the thread is a real record of the day.
     */
    postEvent({
      text, tone = 'green', icon = null, items = [], taskRef = null, date = this.date,
    }) {
      const ref = taskRef || this.taskRef;
      if (!ref || !text) return Promise.resolve(null);
      return this.$apollo
        .mutate({
          mutation: POST_ROUTINE_CHAT_EVENT_MUTATION,
          variables: {
            date, taskRef: ref, text, tone, icon, items,
          },
        })
        .then(() => {
          // Only the visible thread needs re-reading; an event posted against
          // another routine is picked up when that routine is focused.
          if (ref === this.taskRef) this.refetch();
        })
        .catch((error) => {
          console.error('[RoutineChat] postEvent failed:', error);
        });
    },

    /**
     * A chip. All but one are questions, which the model answers.
     *
     * "Add a task" is not a question — it is an affordance, and sending it as a
     * message asked the model to add a task the user had not named yet. It
     * obliged: it invented one, or (having seen the thread's convention) created
     * an item whose entire body was the test prefix. It opens the capture sheet
     * instead, which is where the composer's own + button goes.
     */
    onQuickReply(text) {
      if (text === ADD_TASK_CHIP) {
        this.$emit('add-task');
        return;
      }
      this.send(text);
    },

    async send(text) {
      const body = String(text || '').trim();
      if (!body || !this.taskRef || this.sending) return;

      // The two brief quick replies are answered from the cache the card
      // already renders. Sending them to the model would spend a round trip
      // paraphrasing data that is on the client.
      if (this.answerFromBrief(body)) return;

      // Captured BEFORE the round trip, and used for every side effect below.
      // A free-tier reply can take tens of seconds, and the user can swipe the
      // deck to another routine (or midnight can roll the date) while it is in
      // flight — reading `this.taskRef` afterwards filed the task against
      // whatever routine happened to be focused when the model answered.
      const { taskRef, date } = this;

      this.sending = true;
      this.typing = true;
      this.userScrollIntent = true;
      this.$emit('sent');

      try {
        const { data } = await this.$apollo.mutate({
          mutation: SEND_ROUTINE_CHAT_MUTATION,
          variables: {
            date,
            taskRef,
            text: body,
            context: this.chatContext,
          },
        });

        const result = data && data.sendRoutineChat;
        this.refetch();
        if (!result) return;

        if (result.intent === 'add_tasks' && result.tasks && result.tasks.length) {
          const { ids, failed } = await this.createItems(result.tasks, { taskRef, date });
          // The bubble's text was written by the model BEFORE the create was
          // attempted, and it is persisted — so a failed add left "Added: X" in
          // the thread for good, contradicted only by the pill below it (D-03).
          // The pill stays; the claim itself is corrected in place.
          if (failed.length && result.replyMessage) {
            await this.reviseReply(
              result.replyMessage.id,
              this.createFailureReply(failed, ids.length),
            );
          }
          if (ids.length && result.replyMessage) {
            await this.attachItems(result.replyMessage.id, ids);
          }
          // The pill, as the proposal and brief paths already post one. Without
          // it the thread's event log skipped every chat-driven add, so a failed
          // add and a successful one left the same trace.
          if (ids.length) {
            await this.postEvent({
              text: `${ids.length} task${ids.length === 1 ? '' : 's'} added to the checklist`,
              tone: 'blue',
              icon: 'playlist_add_check',
              items: ids.map(String),
              taskRef,
            });
          }
        } else if (result.intent === 'complete_task' && result.completeItemId) {
          const item = this.goalItems.find((g) => String(g.id) === String(result.completeItemId));
          if (item) {
            this.$emit('complete-item', item);
            if (result.replyMessage) await this.attachItems(result.replyMessage.id, [item.id]);
          }
        } else if (result.intent === 'defer_task' && result.targetItemId) {
          await this.deferItem(result.targetItemId);
        } else if (result.intent === 'skip_task' && result.targetItemId) {
          await this.skipItem(result.targetItemId);
        } else if (result.intent === 'run_agent') {
          // The page owns the agent, as it owns the routine. It gets the
          // routine and day this turn was sent on, not whatever is focused now.
          this.$emit('run-agent', { taskRef, date });
        }

        if (result.error) {
          this.$emit('model-error', result.error);
        }
      } catch (error) {
        console.error('[RoutineChat] send failed:', error);
        this.$notify({
          title: 'Chat unavailable',
          text: "Couldn't reach the routine chat. Check your connection and try again.",
          group: 'notify',
          type: 'error',
          duration: 4000,
        });
      } finally {
        this.typing = false;
        this.sending = false;
      }
    },

    // =====================================================================
    // "Before you start"
    // =====================================================================
    /**
     * Build the focused routine's missing area/project context, now.
     *
     * Three guards before a single network call: a past day renders no brief at
     * all, a signed-out user has no goals to summarise, and a tag already
     * asked for — by this thread, by the routine focused before it, or by the
     * daily sweep inside the TTL — is skipped. `ensureTagContext` guards the
     * rest: it joins an in-flight run rather than starting a second, and
     * refuses a tag it has already spent a run on this session.
     *
     * Nothing here awaits anything or touches the scroller: the pending block
     * appears on the next render, the body arrives when it arrives.
     */
    ensureBriefContext() {
      if (this.isPastDay || !this.contextTags.length) return;
      if (!this.$root.$data.email) return;

      this.contextTags.forEach((tag) => {
        if (this.contextRuns[tag] || isCacheValid(tag)) return;
        this.markContextRun(tag, 'pending');
        ensureTagContext(this, tag)
          .then(() => this.markContextRun(tag, 'settled'))
          // `ensureTagContext` resolves false rather than throwing, so this is
          // belt-and-braces. Either way the thread is left as it was: the
          // placeholder goes, no card, no error bubble.
          .catch(() => this.markContextRun(tag, 'settled'));
      });
    },

    markContextRun(tag, state) {
      if (this._isDestroyed) return;
      // Vue 2 cannot see a new key on a plain object; replace the map.
      this.contextRuns = { ...this.contextRuns, [tag]: state };
    },

    /**
     * Whether this exact step is already on today's checklist.
     *
     * Two sources, deliberately: the local record of what this session added,
     * and the checklist itself. The checklist is the authoritative one — it
     * survives a reload and also catches a step added through AI Search — while
     * the local record covers the gap before the goals query re-reads.
     */
    isStepAdded(text) {
      const value = String(text || '').trim();
      if (!value) return false;
      if (this.addedSteps[`${this.taskRef}|${value}`]) return true;
      return this.goalItems.some((item) => item
        && String(item.body || '').trim() === value);
    },

    rememberStep(text) {
      const value = String(text || '').trim();
      if (!value) return;
      // Vue 2 cannot see a new key on a plain object; replace the map.
      this.addedSteps = { ...this.addedSteps, [`${this.taskRef}|${value}`]: true };
    },

    /**
     * Undo a `rememberStep`. Only for a create that failed: the pill is flipped
     * optimistically, so without this a step whose save fell over stayed marked
     * "Added" — and un-retryable — for the rest of the session.
     */
    forgetStep(text) {
      const value = String(text || '').trim();
      const key = `${this.taskRef}|${value}`;
      if (!value || !this.addedSteps[key]) return;
      const next = { ...this.addedSteps };
      delete next[key];
      this.addedSteps = next;
    },

    toggleBrief() {
      this.briefOpen = {
        ...this.briefOpen,
        [this.taskRef]: !this.briefOpen[this.taskRef],
      };
    },

    /** The composer taking focus collapses the brief. Called by the page. */
    collapseBrief() {
      if (!this.taskRef || !this.briefOpen[this.taskRef]) return;
      this.briefOpen = { ...this.briefOpen, [this.taskRef]: false };
    },

    /**
     * An Add pill. The step string is appended to the checklist **verbatim** —
     * it was generated as a task fragment precisely so it could be.
     */
    async addBriefStep(payload) {
      const text = payload && String(payload.text || '').trim();
      if (!text || this.isPastDay || this.isStepAdded(text)) return;

      // Flip the pill before the round trip, and keep it flipped: the guard
      // against adding twice is this record, not a disabled control.
      this.rememberStep(text);
      const { ids } = await this.createItems([text]);
      // The create did not land, so the pill goes back to Add: leaving it
      // flipped would offer a tick for a task that does not exist.
      if (!ids.length) {
        this.forgetStep(text);
        return;
      }
      await this.postEvent({
        text: `Added “${text}” to the checklist`,
        tone: 'blue',
        icon: 'playlist_add_check',
        items: ids.map(String),
      });
    },

    /**
     * Answer a brief quick reply locally. Returns true when it handled the
     * message, so `send` knows not to call the model.
     */
    answerFromBrief(text) {
      const blocks = this.briefDataBlocks || [];
      const intent = blocks.length ? briefQuickReplyIntent(text) : null;
      if (!intent) return false;

      const reply = intent === 'recap'
        ? { text: buildRecapReply(blocks), proposals: [] }
        : buildPlanReply(blocks);

      const stamp = Date.now();
      this.localMessages = [
        ...this.localMessages,
        {
          id: `${LOCAL_PREFIX}q${stamp}`, from: 'me', kind: 'text', text, items: [], proposals: [],
        },
        {
          id: `${LOCAL_PREFIX}a${stamp}`,
          from: 'routine',
          kind: 'text',
          text: reply.text,
          items: [],
          proposals: reply.proposals,
          added: false,
        },
      ];
      this.$emit('sent');
      this.scrollIntoView();
      return true;
    },

    /** Mark a client-only proposal bubble accepted — there is no row to mutate. */
    markLocalAdded(messageId) {
      this.localMessages = this.localMessages.map((message) => (
        message.id === messageId ? { ...message, added: true } : message
      ));
    },

    /** Accept a break-down turn's three proposals as real checklist items. */
    async addProposals(message) {
      if (!message || !message.proposals || !message.proposals.length) return;
      const { ids, failed } = await this.createItems(message.proposals);
      if (!ids.length) return;
      // Pressed inside a chat bubble, so following its confirmation keeps the
      // user where they already were. Adding a brief step does NOT set this: the
      // brief is pinned at the TOP of the thread, so jumping to the bottom would
      // be the same yank as ticking a task.
      this.userScrollIntent = true;
      if (isLocal(message.id)) {
        // "Plan from next steps" — its proposals ARE the brief's steps, so the
        // pills have to flip too or the same step could be added again. A step
        // whose create failed keeps its Add pill.
        message.proposals
          .filter((step) => failed.indexOf(String(step || '').trim()) === -1)
          .forEach((step) => this.rememberStep(step));
        this.markLocalAdded(message.id);
      } else {
        await this.attachItems(message.id, ids);
      }
      await this.postEvent({
        text: `${ids.length} task${ids.length === 1 ? '' : 's'} added to the checklist`,
        tone: 'blue',
        icon: 'playlist_add_check',
      });
    },

    /**
     * Create day goal items under a routine.
     *
     * **No `goalRef` is sent, deliberately.** The server links a day item to its
     * routine's week goal itself (`resolveDayGoalLink`), and an explicit ref
     * SUPPRESSES that resolution. This used to pass one — copied off a sibling
     * item by an `inheritedGoalRef()` helper — together with a hardcoded
     * `isMilestone: false`, which is the one combination `addGoalItem` refuses
     * outright ("When goalRef is provided, isMilestone must be true"). Every
     * chat-created task on a routine whose checklist was already linked to a
     * week goal therefore threw, while the reply above it still said "Added".
     * Routines with no linked sibling sent no ref and worked, which is what made
     * it read as intermittent.
     *
     * Omitting it is not a behaviour change: the server returns the same
     * `goalRef` and `isMilestone: true` the sheet's item gets. One owner of the
     * rule instead of two, and the drifted copy is gone.
     *
     * `taskRef`/`date` are PARAMETERS, not reads of `this`: the caller may have
     * been awaiting the model while the user swiped to another routine.
     *
     * Resolves `{ ids, failed }`: every caller announces what it added, so it
     * has to be able to tell a create that landed from one that did not.
     */
    async createItems(bodies, { taskRef = this.taskRef, date = this.date } = {}) {
      // Nothing can be added to a checklist that has already closed — the same
      // rule the brief's Add pill has always applied, which `send` did not, so
      // chatting on yesterday wrote real items onto yesterday.
      if (this.isPastDay) {
        this.notifyPastDay();
        return { ids: [], failed: [] };
      }
      const ids = [];
      const failed = [];
      // Sequential: addGoalItem's optimistic cache write reads the day goal it
      // just wrote to, so concurrent creates race each other's reads.
      for (let i = 0; i < bodies.length; i += 1) {
        const body = String(bodies[i] || '').trim();
        if (body) {
          try {
            // eslint-disable-next-line no-await-in-loop
            const created = await this.$goals.addGoalItem({
              body,
              period: 'day',
              date,
              taskRef,
              isComplete: false,
              isMilestone: false,
            });
            if (created && created.id) ids.push(created.id);
            else failed.push(body);
          } catch (error) {
            console.error('[RoutineChat] createItems failed:', error);
            failed.push(body);
          }
        }
      }
      // A console line is not enough. The reply bubble above has already told
      // the user the tasks were added, so a create that fails without saying so
      // leaves the thread asserting something the checklist contradicts — which
      // is exactly how the goalRef bug stayed invisible.
      if (failed.length) this.notifyCreateFailed(failed.length, ids.length);
      if (ids.length) this.$emit('items-created', ids);
      if (failed.length) await this.reportCreateFailure(failed);
      return { ids, failed };
    },

    /**
     * Say so when a write the reply already announced did not land. The reply
     * bubble's text came from the model before the write was attempted, so an
     * event pill under it is the honest record, written the same way every
     * other thread write logs itself.
     */
    reportFailure(text) {
      return this.postEvent({ text, tone: 'orange', icon: 'error_outline' });
    },

    reportCreateFailure(failed) {
      return this.reportFailure(failed.length === 1
        ? `Couldn’t add “${failed[0]}” to the checklist. Try again.`
        : `Couldn’t add ${failed.length} tasks to the checklist. Try again.`);
    },

    /**
     * What a reply bubble should say instead of the add it claimed, given what
     * the create actually did. Same numbers as `notifyCreateFailed`: the toast
     * is the moment, this is what the thread reads after a reload.
     */
    createFailureReply(failed, added) {
      const what = failed.length === 1 ? `“${failed[0]}”` : `those ${failed.length} tasks`;
      return added
        ? `I added ${added} of ${added + failed.length} — ${what} didn’t save. Try again.`
        : `I couldn’t add ${what} to the checklist — nothing was saved. Try again.`;
    },

    /**
     * The item a `defer_task` / `skip_task` turn named, re-resolved against the
     * checklist this container is actually holding.
     *
     * The id is already validated against the routine's open items server-side
     * (`chatApi.js`), and is checked again here for the same reason a
     * `completeItemId` is: an item this client has since dropped must not be
     * written to blind.
     */
    targetItem(id) {
      return this.goalItems.find((item) => item
        && String(item.id) === String(id)
        && !item.isComplete) || null;
    },

    /**
     * Move the named item to tomorrow.
     *
     * One `updateGoalItem` carrying a different `date` — the same single write
     * the goal sheet's date chips use. The resolver relocates the subdocument,
     * keeps its `_id` and stamps the `rescheduled` status, and it `$set`s every
     * field it is handed, so the item's current values go with the change (see
     * GoalItemSheetContainer.writeItem). `goalRef`/`isMilestone` travel as a
     * pair and the period does not change, so the link stays valid on the
     * target day.
     */
    async deferItem(id) {
      const item = this.targetItem(id);
      if (!item) return;
      const target = moment(this.date, 'DD-MM-YYYY').add(1, 'days').format('DD-MM-YYYY');
      try {
        await this.$apollo.mutate({
          mutation: UPDATE_GOAL_ITEM_FIELDS_MUTATION,
          variables: {
            id: item.id,
            date: target,
            period: 'day',
            body: item.body || '',
            contribution: item.contribution || '',
            reward: item.reward || '',
            deadline: item.deadline || '',
            isMilestone: !!item.isMilestone,
            taskRef: item.taskRef || '',
            goalRef: item.goalRef || '',
            tags: (item.tags || []).slice(),
          },
        });
      } catch (error) {
        console.error('[RoutineChat] deferItem failed:', error);
        await this.reportFailure(`Couldn’t move “${item.body}” to tomorrow. Try again.`);
        return;
      }
      // A date move changes which day's list the item is in, and list membership
      // is the one thing an entity-level write cannot express: the page re-reads.
      this.$emit('items-moved', [item.id]);
      await this.postEvent({
        text: `“${item.body}” moved to tomorrow`,
        tone: 'blue',
        icon: 'event',
      });
    },

    /**
     * Record the named item as missed for today.
     *
     * `markGoalItemMissed` writes the status D-07 added for a day that did not
     * happen and deliberately leaves `isComplete` alone, so the item still
     * counts as outstanding — nothing is created on another day, which is why
     * the pill says "missed" and not "carried over".
     */
    async skipItem(id) {
      const item = this.targetItem(id);
      if (!item) return;
      try {
        await this.$apollo.mutate({
          mutation: MARK_GOAL_ITEM_MISSED_MUTATION,
          variables: { id: item.id, isMissed: true },
        });
      } catch (error) {
        console.error('[RoutineChat] skipItem failed:', error);
        await this.reportFailure(`Couldn’t mark “${item.body}” missed. Try again.`);
        return;
      }
      await this.postEvent({
        text: `“${item.body}” marked missed for today`,
        tone: 'orange',
        icon: 'remove_circle_outline',
      });
    },

    /** Say that the chat could not add what its reply already claimed. */
    notifyCreateFailed(failed, added) {
      this.$notify({
        title: added
          ? `Only ${added} of ${added + failed} tasks were added`
          : `Couldn't add ${failed === 1 ? 'that task' : `those ${failed} tasks`}`,
        text: "The reply above is ahead of the checklist — the task didn't save. "
          + 'Try adding it from the checklist instead.',
        group: 'notify',
        type: 'error',
        duration: 5000,
      });
    },

    notifyPastDay() {
      this.$notify({
        title: 'That day is closed',
        text: "You can read this thread, but nothing can be added to a past day's "
          + 'checklist. Switch to today to add a task.',
        group: 'notify',
        type: 'info',
        duration: 4000,
      });
    },

    /**
     * Rewrite a persisted reply's text. Only for a bubble the write contradicted
     * — `text` is what a reload reads back, so leaving it is the whole defect.
     */
    reviseReply(messageId, text) {
      return this.$apollo
        .mutate({
          mutation: REVISE_ROUTINE_CHAT_REPLY_MUTATION,
          variables: { id: messageId, text },
        })
        .then(() => this.refetch())
        .catch((error) => {
          console.error('[RoutineChat] reviseReply failed:', error);
        });
    },

    attachItems(messageId, items) {
      return this.$apollo
        .mutate({
          mutation: MARK_ROUTINE_CHAT_ADDED_MUTATION,
          variables: { id: messageId, items: items.map(String) },
        })
        .then(() => this.refetch())
        .catch((error) => {
          console.error('[RoutineChat] attachItems failed:', error);
        });
    },
  },
};
</script>

<style src="@routine-notes/ui/styles/app/containers/RoutineChatContainer.css"></style>
