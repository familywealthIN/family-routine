<template>
  <div class="rn-home" :class="[`rn-home--${shell}`, { 'rn-home--typing': composerFocused }]">
    <!-- ================= PHONE ================= -->
    <template v-if="shell === 'phone'">
      <routine-top-bar
        ref="topbar"
        title="Home"
        :ticked="!!(focusRow && focusRow.ticked)"
        :routine-name="focusRow ? focusRow.name : ''"
        :flying="!!fly"
        :mini-color="miniColor"
        :mini-glyph="miniGlyph"
        :mini-title="miniTitle"
        :mini-breathing="agentLive"
        :mini-ring-ms="agentRingMs"
        :available="(homeXpBalance && homeXpBalance.available) || 0"
        :pending-today="(homeXpBalance && homeXpBalance.pendingToday) || 0"
        :entitled="!!(homeXpBalance && homeXpBalance.entitled)"
        :points-loading="$apollo.queries.xpBalance.loading && !homeXpBalance"
        :points-error="xpBalanceError && !homeXpBalance"
        :picture="profileImage"
        :user-name="userName"
        :inbox-count="inboxCount"
        :subtitle="daySummary"
        @open-drawer="drawerOpen = true"
        @mini-click="onMiniClick"
        @open-points="goTo('/progress')"
        @open-inbox="inboxOpen = true"
      />

      <!-- Always shown: the owner wants the week in view, not behind a grab handle. -->
      <div class="rn-home__week" :style="weekStripStyle" data-testid="week-strip">
        <weekday-selector-container
          :selectedDate="date"
          :skipped-dates="skippedDates"
          :today-date="todayDate"
          @date-selected="handleDateSelected"
          @long-press="onDayLongPress"
        />
      </div>

      <div class="rn-home__phone-body">
        <!-- Pull down from the top of the card to refetch the day. -->
        <pull-to-refresh :refreshing="refreshing" @refresh="pullRefresh">
          <routine-deck
            :has-prev="focusIndex > 0"
            :has-next="focusIndex < rows.length - 1"
            @prev="focusPrev"
            @next="focusNext"
          >
            <routine-focus-card v-if="focusRow" ref="card" v-bind="cardProps" v-on="cardHandlers">
              <template #thread>
                <routine-chat-container v-bind="chatProps" ref="chat" v-on="chatHandlers" />
              </template>
            </routine-focus-card>
            <div v-else class="rn-home__empty">
              <p>{{ emptyMessage }}</p>
              <button type="button" class="rn-home__empty-btn" @click="goTo('/settings')">
                Open Routine Settings
              </button>
            </div>
          </routine-deck>
        </pull-to-refresh>

        <routine-composer
          v-if="focusRow"
          v-model="chatText"
          variant="phone"
          :placeholder="composerPlaceholder"
          :disabled="chatDisabled"
          :add-disabled="isPastDay"
          @send="sendChat"
          @focus="onComposerFocus(true)"
          @blur="onComposerBlur"
          @add-task="openAiSearch"
        />
      </div>

      <!-- The pre-redesign MobileLayout's bottom nav, as it was: a Vuetify
           v-bottom-nav pinned with position: fixed to the real viewport bottom.
           An in-flow bar under a 100vh/100dvh column fell off-screen in the
           iPhone standalone PWA, whose vh units disagree with the window. -->
      <!-- Hidden while the chat input has focus, so the input sits right on
           the keyboard instead of a tab bar's height above it. -->
      <v-bottom-nav
        v-show="!composerFocused"
        :value="true"
        :active="activeNavRoute"
        fixed
        color="white"
        class="rn-home__nav"
        data-testid="home-bottom-nav"
      >
        <v-btn
          v-for="item in navItems"
          :key="item.route"
          color="primary"
          flat
          :value="item.route"
          @click="goTo(item.route)"
        >
          <span>{{ item.label }}</span>
          <v-icon>{{ item.icon }}</v-icon>
        </v-btn>
      </v-bottom-nav>
    </template>

    <!-- ================= TABLET / DESKTOP ================= -->
    <!--
      The rail (tablet) and sidebar (desktop) are the chassis' — the same
      AppShell every other page renders — so nav, hover, More and the profile
      row cannot drift from the rest of the app again. Home keeps its own main
      column through the `main` slot: its date header and 3:2 checklist/chat
      split are measured to the design and the generic head/body cannot hold them.
    -->
    <app-shell-container
      v-else
      class="rn-home__shell"
      active="home"
      :more-initially-open="false"
      :scores="stimulusTotals"
      :streak-days="streakDays"
      :streak-hint="streakHint"
      @navigate="onShellNavigate"
    >
      <!-- Desktop only: the shell renders `sidebar` under the nav. -->
      <template v-slot:sidebar>
        <routine-rail
          class="rn-home__rail"
          layout="rows"
          :routines="rows"
          :ticked-count="tickedCount"
          :day-label="railDayLabel"
          @focus-routine="setFocus"
        />
      </template>

      <template v-slot:main>
        <div class="rn-home__main">
          <header class="rn-home__header">
            <div class="rn-home__header-text">
              <div class="rn-home__date">{{ longDate }}</div>
              <div class="rn-home__header-sub">
                {{ daySummary }}
              </div>
            </div>
            <div class="rn-home__header-week">
              <!--
                Both large shells draw the header strip at the same size: the
                design's iPad (6a) and desktop (6b) frames each put a 28px ring in
                a 38px cell. Desktop used to ask for 36 — the phone ring — which
                made the whole strip read a size too big.
              -->
              <weekday-selector-container
                :selectedDate="date"
                :ring-size="headerRingSize"
                :skipped-dates="skippedDates"
                :today-date="todayDate"
                @date-selected="handleDateSelected"
                @long-press="onDayLongPress"
              />
            </div>
            <div
              class="rn-home__inbox"
              title="Inbox"
              data-testid="header-inbox"
              @click="inboxOpen = true"
            >
              <i class="rn-mi">inbox</i>
              <span
                v-if="inboxCount"
                class="rn-home__inbox-badge"
                data-testid="header-inbox-badge"
              >{{ inboxCount }}</span>
            </div>
            <focus-points-chip
              :available="(homeXpBalance && homeXpBalance.available) || 0"
              :pending-today="(homeXpBalance && homeXpBalance.pendingToday) || 0"
              :entitled="!!(homeXpBalance && homeXpBalance.entitled)"
              :loading="$apollo.queries.xpBalance.loading && !homeXpBalance"
              :error="xpBalanceError && !homeXpBalance"
              :size="28"
              @click="goTo('/progress')"
            />
          </header>

          <routine-rail
            v-if="shell === 'tablet'"
            layout="chips"
            :routines="rows"
            :ticked-count="tickedCount"
            @focus-routine="setFocus"
          />

          <!-- The installed app has no browser reload: pull down on either pane. -->
          <pull-to-refresh :refreshing="refreshing" @refresh="pullRefresh">
            <div class="rn-home__content">
              <routine-focus-card v-if="focusRow" ref="card" v-bind="cardProps" v-on="cardHandlers" />
              <div v-else class="rn-home__empty rn-home__empty--pane">
                <p>{{ emptyMessage }}</p>
                <button type="button" class="rn-home__empty-btn" @click="goTo('/settings')">
                  Open Routine Settings
                </button>
              </div>

              <section v-if="focusRow" class="rn-home__chat-pane">
                <header class="rn-home__chat-head">
                  <div
                    class="rn-home__chat-avatar"
                    :style="{ background: focusRow.stimulusTint, color: focusRow.stimulusColor }"
                  >
                    <i class="rn-mi">forum</i>
                  </div>
                  <div class="rn-home__chat-head-text">
                    <div class="rn-home__chat-name">{{ focusRow.name }}</div>
                    <div class="rn-home__chat-sub">{{ chatSubline }}</div>
                  </div>
                </header>
                <div class="rn-home__chat-body rn-hidescroll">
                  <routine-chat-container v-bind="chatProps" ref="chat" v-on="chatHandlers" />
                </div>
                <routine-composer
                  v-model="chatText"
                  :variant="shell"
                  :placeholder="composerPlaceholder"
                  :disabled="chatDisabled"
                  :add-disabled="isPastDay"
                  @send="sendChat"
                  @focus="onComposerFocus(false)"
                  @add-task="openAiSearch"
                />
              </section>
            </div>
          </pull-to-refresh>
        </div>
      </template>
    </app-shell-container>

    <!-- ================= SHARED OVERLAYS ================= -->
    <!-- The on-time ribbon is read each time the drawer opens, so it has the latest ticks. -->
    <routine-timing-container
      v-slot="{ timing }"
      :start-date="timingWindow.startDate"
      :end-date="timingWindow.endDate"
      :today="todayDate"
      :paused="!drawerOpen"
    >
      <user-drawer
        :value="drawerOpen"
        :name="userName"
        :email="userEmail"
        :picture="profileImage"
        :stimulus-totals="stimulusTotals"
        :streak-days="streakDays"
        :streak-hint="streakHint"
        :nav-items="drawerNavItems"
        :timing="drawerTiming(timing, todayDate)"
        @input="drawerOpen = $event"
        @navigate="onDrawerNavigate"
      />
    </routine-timing-container>

    <!--
      The Start Work sheet. It owns its own chassis sheet now (`sheet` prop) rather
      than being wrapped in `RoutineSheet`, because the design gives it a header of
      its own — routine name plus "09:00 – 12:30 · earns +12 pts" — and no close
      button, which an outer titled sheet cannot express.

      The quick-task form, not a bare button row: an agent has nothing to run
      against until the routine has a goal item, so the sheet that starts a routine
      must be able to create one. Type the task, pick the parent goal it rolls up
      into, and Start Task / Start Agent create it before ticking. Same container
      the classic dashboard's quick-task modal mounts (inline there — `sheet`
      defaults to false), so it brings the already-passed points note, the Related
      Goals timeline and the action buttons with it.

      `locked-item` is the dashboard's other dialog folded in. There, a routine
      that ALREADY had a day goal item got a goal-action modal instead of the
      create form, showing the item itself above Start Task / Start Agent / Build
      Agent. One sheet does both now: it names what is locked in when there is
      something, and asks for one when there is not.

      `v-if` keeps the mount/unmount semantics `RoutineSheet` had, so the container
      still refetches on each open via the `actionSheetKey` bump.
    -->
    <quick-goal-creation
      v-if="actionSheetOpen"
      :key="actionSheetKey"
      sheet
      :open="actionSheetOpen"
      :shell="shell"
      :routine-name="focusRow ? focusRow.name : ''"
      :routine-time="focusRow ? focusRow.time : ''"
      :routine-end-time="focusWindowInfo.endTime"
      :earn-points="focusRow ? focusRow.points : 0"
      :description="focusRow ? focusRow.description : ''"
      :goals="displayGoals"
      :date="date"
      period="day"
      :tasklist="tasklist"
      :selectedTaskRef="focusRow ? focusRow.id : ''"
      :redeem-cost="actionRedeemCost"
      :open-item-count="focusOpenItemCount"
      :locked-item="focusLockedItem"
      allow-start-without-task
      @close="actionSheetOpen = false"
      @start-quick-goal-task="onStartTask"
      @start-agent="onStartAgent"
      @build-agent="onBuildAgent"
    />

    <!--
      Tapping a checklist row opens the goal item itself — the goal-item page
      (`sheetGoal`). It replaced a read-only summary sheet: the row was the only
      way into an item from this screen, and it could not change anything, so
      every edit meant leaving Home for the classic dashboard.

      Always mounted, visibility driven by `:open`. It must NOT be `v-if`-ed on
      the open item: delete and "move to tomorrow" both close the sheet while
      their mutation is still in flight, and a container torn down underneath a
      pending promise never reports the change the page refetches on.
    -->
    <goal-item-sheet-container
      :open="!!openGoalItem"
      :shell="shell"
      :item="openGoalItem"
      :date="openGoalItemDate"
      period="day"
      :period-label="goalSheetPeriodLabel"
      :routine-label="goalSheetRoutineLabel"
      :goal-ref-label="goalSheetGoalRefLabel"
      :date-label="goalSheetDateLabel"
      :date-locked="goalSheetDateLocked"
      :date-options="goalSheetDateOptions"
      :tag-universe="tagUniverse"
      :tag-usage="tagUsage"
      :reward-meta="goalSheetRewardMeta"
      :reward-new="goalSheetRewardNew"
      @close="closeGoalItem"
      @toggle-item="toggleOpenGoalItem"
      @open-transcript="openTranscript"
      @reward-seen="markRewardSeen"
      @changed="onGoalItemChanged"
    />

    <!-- Tasks with no routine. The checklist groups by routine, so without this
         sheet an item created without one is invisible on this screen. -->
    <inbox-sheet-container
      :open="inboxOpen"
      :shell="shell"
      :items="inboxItems"
      :current-routine="inboxTargetRoutine"
      :routines="inboxRoutines"
      :date="date"
      period="day"
      @close="inboxOpen = false"
      @changed="refetchGoals"
      @pending-count="inboxPendingCount = $event"
    />

    <skip-day-container
      :open="skipSheetOpen"
      :shell="shell"
      :day-label="skipDayLabel"
      :skipped="isSkippedDay"
      :routine-id="did"
      @close="skipSheetOpen = false"
      @changed="onSkipChanged"
    />

    <!--
      The same form the Agents page and Routine Settings use. Home used to mount
      `AgentEditModal` — a second Vuetify agent form with its own save path and
      its own idea of which routines are free (it offered routines that already
      have an agent, which the unique index then refuses). One form, one rule.
    -->
    <agent-form-container
      ref="agentForm"
      :shell="shell"
      @saved="onAgentSaved"
      @removed="onAgentSaved"
    />

    <paywall-drawer
      v-model="paywallDrawerOpen"
      :cost="paywallCost"
      :available="(homeXpBalance && homeXpBalance.available) || 0"
      :show-purchase="showPaywallPurchase"
    />

    <!-- A new user's first look around (utils/homeTour.js), or a replay from About. -->
    <guided-tour :open="tourOpen" :steps="tourSteps" @close="onTourClose" />

    <!-- Tick flight: a ghost ring (and title) arcing to the header centre. -->
    <template v-if="fly">
      <div
        v-if="fly.name"
        class="rn-home__fly-title"
        :style="flyTitleStyle"
      >{{ fly.name }}</div>
      <div class="rn-home__fly-ring" :style="flyRingStyle">
        <i class="rn-mi rn-home__fly-glyph">check</i>
      </div>
    </template>
  </div>
</template>

<script>
/* eslint-disable no-param-reassign */
import moment from 'moment';
import gql from 'graphql-tag';

import RoutineFocusCard from '@routine-notes/ui/organisms/RoutineFocusCard/RoutineFocusCard.vue';
import RoutineDeck from '@routine-notes/ui/organisms/RoutineDeck/RoutineDeck.vue';
import RoutineComposer from '@routine-notes/ui/organisms/RoutineComposer/RoutineComposer.vue';
import RoutineTopBar from '@routine-notes/ui/organisms/RoutineTopBar/RoutineTopBar.vue';
import UserDrawer from '@routine-notes/ui/organisms/UserDrawer/UserDrawer.vue';
import GuidedTour from '@routine-notes/ui/organisms/GuidedTour/GuidedTour.vue';
import { PaywallDrawer } from '@routine-notes/ui/organisms';
import { buildTagUniverse } from '@routine-notes/ui/utils/tags';
import RoutineRail from '@routine-notes/ui/molecules/RoutineRail/RoutineRail.vue';
import FocusPointsChip from '@routine-notes/ui/molecules/FocusPointsChip/FocusPointsChip.vue';
import PullToRefresh from '@routine-notes/ui/molecules/PullToRefresh/PullToRefresh.vue';
import { FOCUS_NAV, agentStageOf, AGENT_LIVE_STAGES } from '@routine-notes/ui/constants/routineFocus';
import { MORE_NAV } from '@routine-notes/ui/constants/navigation';
import { homeTourSteps } from '@routine-notes/ui/constants/homeTour';

import WeekdaySelectorContainer from '../containers/WeekdaySelectorContainer.vue';
import RoutineChatContainer from '../containers/RoutineChatContainer.vue';
import QuickGoalCreation from '../containers/QuickGoalCreationContainer.vue';
import GoalItemSheetContainer from '../containers/GoalItemSheetContainer.vue';
import InboxSheetContainer from '../containers/InboxSheetContainer.vue';
import SkipDayContainer from '../containers/SkipDayContainer.vue';
import AgentFormContainer from '../containers/AgentFormContainer.vue';
import AppShellContainer from '../containers/AppShellContainer.vue';
import RoutineTimingContainer from '../containers/RoutineTimingContainer.vue';
import { drawerWindow, drawerTiming } from '../utils/routineTiming';
import {
  ROUTINE_DATE_QUERY,
  DAILY_GOALS_QUERY,
  XP_BALANCE_QUERY,
  GOALS_BY_GOAL_REF_QUERY,
  REDEEM_ROUTINE_ITEM_MUTATION,
} from '../composables/graphql/queries';
import { XP_PAYWALL_PURCHASE } from '../config/featureFlags';
import { TIMES_UP_TIME, PROACTIVE_START_TIME } from '../constants/settings';
import {
  updateRoutineTaskInCache,
  updateRoutineTaskKEarnedInCache,
  updateWeekStimuliKInCache,
} from '../composables/useApolloCacheUpdates';
import eventBus, { EVENTS } from '../utils/eventBus';
import { MeasurementMixin } from '../utils/measurementMixins';
import intelligentRefreshMixin from '../mixins/intelligentRefreshMixin';
import { routinePassWaitMixin } from '../mixins/routinePassWaitMixin';
import { dashboardContextMixin } from '../mixins/dashboardContextMixin';
import { pendingMutations } from '../utils/pendingMutations';
import { guardFields, releaseEntity } from '../utils/cacheGuard';
import { startAgentWhenReady } from '../utils/agentStart';
import { runNewDayReset } from '../utils/newDay';
import { isHomeTourOwed, settleHomeTour } from '../utils/homeTour';
import {
  homeDay, homeTemplate, homeXp, saveHomeDay, saveHomeXp,
} from '../utils/homeSnapshot';
import { optimisticRoutine, withClockFlags } from '../utils/optimisticDay';
import { describeRedeemFailure, describeRedeemReceipt } from '../utils/routineTaskDisplay';
import { scopeGoalsToRef } from '../utils/goalRefScope';
import { threshold } from '../utils/getDates';
import refuseAgentWithoutPoints from '../utils/agentPointsGuard';
import {
  buildRoutineRows, findCurrentRoutine, focusWindow, buildCascade, pickCascadeItem,
  earnedDeltas, TICK_STIMULUS,
} from '../utils/routineFocusModel';

// How long the fly ghost lives (keyframes run 0.8s).
const FLY_MS = 820;
// A day counts toward the streak once this many routines are ticked.
const STREAK_TICKS = 3;
// The ring inside a tablet/desktop header day cell. Both large frames (6a, 6b)
// draw 28px; only the phone's own strip runs at 36.
// TODO move to packages/ui/constants/routineFocus.js — a per-shell token.
const HEADER_RING_SIZE = 28;
// The phone strip's height. The design declares it as a token
// (`weekMaxH: '80px'`) rather than letting the cells decide, so the card below
// it does not shift as the rings change size.
//
// 68, not the design's 80: the token sizes a box whose CONTENT the design does
// not pin, and ours came to 73px of label + ring inside 80, leaving a dead band
// under the rings. With the day cell's 12px vertical padding down to 6px the
// content is 61px, so 68 keeps the same breathing room the 80 was meant to give
// — measured, not guessed.
// TODO move to packages/ui/constants/routineFocus.js — a per-shell token.
const WEEK_STRIP_OPEN_PX = 68;
// Which agent transcripts have been looked at, so the orange NEW pill is about
// this user and not about this page load. Ids only — the transcript itself lives
// on the goal item.
const REWARD_SEEN_KEY = 'rn-reward-seen';
// Shortest time the pull-to-refresh spinner shows, so a fast refetch still reads as one.
const PULL_MIN_SPIN_MS = 600;
// How long a push deep link waits for pass/wait maintenance to settle its
// routine before saying so, rather than acting on flags still being written.
const ROUTE_SETTLE_MS = 15000;
// A beat to see Home before the tour dims it.
const TOUR_DELAY_MS = 700;
// Day-goal quick-picks on the goal-item page: today, tomorrow, and the start of
// next week (the design's "Mon").
const DATE_PICKS = [
  { key: 'today', label: 'Today', days: 0 },
  { key: 'tomorrow', label: 'Tomorrow', days: 1 },
];

export default {
  name: 'RoutineFocus',
  components: {
    RoutineTimingContainer,
    RoutineFocusCard,
    RoutineDeck,
    RoutineComposer,
    RoutineTopBar,
    UserDrawer,
    GuidedTour,
    RoutineRail,
    FocusPointsChip,
    PullToRefresh,
    QuickGoalCreation,
    PaywallDrawer,
    WeekdaySelectorContainer,
    RoutineChatContainer,
    GoalItemSheetContainer,
    InboxSheetContainer,
    SkipDayContainer,
    AgentFormContainer,
    AppShellContainer,
  },
  mixins: [
    MeasurementMixin,
    intelligentRefreshMixin,
    routinePassWaitMixin,
    dashboardContextMixin,
  ],
  apollo: {
    routineDate: {
      query: ROUTINE_DATE_QUERY,
      // Routine tasks reuse the same _id across days, so Apollo normalises
      // them to one entity per task; without a network reconcile a new day
      // could show the previous day's cached stimuli.
      fetchPolicy: 'cache-and-network',
      skip() {
        return !this.$root.$data.email;
      },
      variables() {
        return { date: this.date };
      },
      update(data) {
        this.routineFirstLoad = false;
        if (data.routineDate) {
          this.did = data.routineDate.id || '';
          this.$routine.setSkipDay(!!data.routineDate.skip);
          saveHomeDay(this.userEmail, data.routineDate.date || this.date, { routineDate: data.routineDate });
          return data.routineDate;
        }
        if (data.routineDate === null) this.addNewDayRoutine();
        return null;
      },
      result({ data }) {
        if (data) this.loadError = false;
      },
      error(error) {
        console.error('[RoutineFocus] routine query error:', error);
        this.loadError = true;
      },
    },
    goals: {
      query: DAILY_GOALS_QUERY,
      skip() {
        return !this.$root.$data.email;
      },
      variables() {
        return { date: this.date };
      },
      update(data) {
        this.goalsFirstLoad = false;
        const goals = data && data.optimizedDailyGoals;
        if (Array.isArray(goals)) {
          // Which day `goals` belongs to: Apollo keeps the previous day's list
          // on screen until the new day's arrives.
          this.goalsDate = this.date;
          saveHomeDay(this.userEmail, this.date, { goals });
        }
        return goals;
      },
      error(error) {
        console.error('[RoutineFocus] daily goals query error:', error);
      },
    },
    xpBalance: {
      query: XP_BALANCE_QUERY,
      skip() {
        return !this.$root.$data.email;
      },
      update(data) {
        if (data && data.xpBalance) saveHomeXp(this.userEmail, data.xpBalance);
        return data && data.xpBalance;
      },
      result({ data }) {
        if (data) this.xpBalanceError = false;
      },
      // A failed load leaves the balance unknown, not zero.
      error(error) {
        console.error('[RoutineFocus] xpBalance query error:', error);
        this.xpBalanceError = true;
      },
    },
    cascadeChildren: {
      query: GOALS_BY_GOAL_REF_QUERY,
      skip() {
        return !this.$root.$data.email || !this.cascadeGoalItemId;
      },
      variables() {
        return { goalRef: this.cascadeGoalItemId };
      },
      // The server returns the COMPLETE goalItems list on purpose — filtering
      // it server-side would overwrite the same normalized Goal entity the
      // dashboard reads (see utils/goalRefScope.js). Scope it here.
      update(data) {
        return scopeGoalsToRef(data.goalsByGoalRef, this.cascadeGoalItemId);
      },
      error(error) {
        console.error('[RoutineFocus] cascade children query error:', error);
      },
    },
  },
  data() {
    return {
      date: moment().format('DD-MM-YYYY'),
      todayDate: moment().format('DD-MM-YYYY'),
      now: moment(),
      nowTimerId: null,
      composerFocused: false,
      composerBlurTimer: null,
      did: '',
      // Which routine the screen is concentrated on. Empty = "follow the clock".
      focusRoutineId: '',
      period: 'day',
      checklistOpen: true,
      // Pull-to-refresh refetch in flight (phone card, or both panes on tablet/desktop).
      refreshing: false,
      drawerOpen: false,
      actionSheetOpen: false,
      // Bumped each time the action sheet opens so <quick-goal-creation>
      // remounts fresh — clears stale loading state and refetches the Goal
      // Task dropdown, which picks up week goals added since the app loaded.
      actionSheetKey: 0,
      // The checklist row the goal sheet is showing, by id. Held as an id, not
      // the object: the sheet edits the item, and a captured object would keep
      // rendering the values from the moment it was tapped.
      openGoalItemId: '',
      inboxOpen: false,
      // Unrouted tasks the Inbox sheet holds that `inboxItems` (today's goal
      // items with no routine) does not — reported by the container.
      inboxPendingCount: 0,
      skipSheetOpen: false,
      rewardSeen: {},
      paywallDrawerOpen: false,
      paywallCost: 0,
      showPaywallPurchase: XP_PAYWALL_PURCHASE,
      chatText: '',
      // Transient tick-flight geometry (phone only).
      fly: null,
      flyTimer: null,
      // taskRefs whose END event is on the wire — the design's `firing` stage.
      endEventFiring: {},
      routineFirstLoad: true,
      goalsFirstLoad: true,
      // The date `goals` was last answered for (see the goals query's update).
      goalsDate: '',
      // Routines ticked while Home was still drawing its placeholder: green at
      // once, and the tick itself goes out the moment the real day arrives
      // (`tickRoutine`).
      localTicks: {},
      // True while the day's routine document is being created. Without it the
      // gap between "no routine for today" and "created + refetched" paints the
      // empty state, which reads as "you have no routine items".
      preparingRoutine: false,
      loadError: false,
      xpBalanceError: false,
      dispatchedRouteAction: '',
      // The deep link waiting for its routine's flags to settle, and whether
      // that wait has run out (see `awaitRouteSettle`).
      routeSettleKey: '',
      routeSettleExpired: '',
      routeSettleTimer: null,
      // The Home tour is due (see `tourOpen` for when it may actually show).
      tourDue: false,
      tourTimer: null,
      mountTime: Date.now(),
    };
  },
  computed: {
    // --- shell ------------------------------------------------------------
    /**
     * phone < 600 · tablet 600–1263 (iPad mini landscape is 1133) · desktop ≥ 1264.
     */
    shell() {
      const bp = this.$vuetify.breakpoint;
      if (bp.xsOnly) return 'phone';
      return bp.width >= 1264 ? 'desktop' : 'tablet';
    },
    isToday() {
      return this.date === this.todayDate;
    },
    /**
     * Pass/wait maintenance writes to the document `did` names, deciding
     * "passed" from the time of day alone — so it must only run when the loaded
     * document IS today's. Around a day switch or midnight `date` can already
     * say today while `routineDate`/`did` still hold another day, and that
     * used to stamp tomorrow's morning routines "Missed".
     */
    canMaintainPassWait() {
      const doc = this.routineDate;
      return this.isToday
        && !!doc && doc.date === this.todayDate
        && !!this.did && this.did === doc.id;
    },
    /**
     * Strictly behind today. A future day still accepts checklist items, so it
     * is not "past" for the purposes of the chat brief's Add pills.
     */
    isPastDay() {
      if (this.isToday) return false;
      return moment(this.date, 'DD-MM-YYYY')
        .isBefore(moment(this.todayDate, 'DD-MM-YYYY'), 'day');
    },
    /** The rail header names the viewed day; only today is "TODAY". */
    railDayLabel() {
      if (this.isToday) return 'TODAY';
      return moment(this.date, 'DD-MM-YYYY').format('ddd D MMM').toUpperCase();
    },
    longDate() {
      return moment(this.date, 'DD-MM-YYYY').format('dddd, D MMMM');
    },
    userName() {
      return this.$root.$data.name || '';
    },
    userEmail() {
      return this.$root.$data.email || '';
    },
    profileImage() {
      return this.$root.$data.picture || '/img/default-user.png';
    },

    // --- routine + goal data ---------------------------------------------
    /**
     * A routineDate.tasklist can repeat the same task id, which gives duplicate
     * v-for keys and two cards rendering the same routine. Dedupe on read.
     */
    tasklist() {
      const list = (this.dayRoutine && this.dayRoutine.tasklist) || [];
      const seen = {};
      return list
        .filter((task) => {
          if (!task || !task.id || seen[task.id]) return false;
          seen[task.id] = true;
          return true;
        })
        .map((task) => (this.localTicks[task.id] && !task.ticked ? { ...task, ticked: true } : task));
    },
    /**
     * The server's routine for the viewed date. Apollo keeps the previous
     * date's routine on screen while a new date loads, which used to draw one
     * day's routine under another day's header.
     */
    liveRoutine() {
      const doc = this.routineDate;
      return doc && doc.date === this.date ? doc : null;
    },
    /**
     * What Home draws until the server answers (utils/homeSnapshot.js,
     * utils/optimisticDay.js): the day as this device last read it, or — for a
     * day it has never read, like the first open of the day — the routine
     * template, started clean. Never written against: it has no document id.
     */
    placeholderRoutine() {
      if (this.liveRoutine) return null;
      const day = homeDay(this.userEmail, this.date);
      if (day && day.routineDate) {
        return this.isToday ? withClockFlags(day.routineDate, this.date, this.now) : day.routineDate;
      }
      return optimisticRoutine(homeTemplate(this.userEmail), this.date, {
        now: this.now, today: this.todayDate,
      });
    },
    dayRoutine() {
      return this.liveRoutine || this.placeholderRoutine;
    },
    showingPlaceholder() {
      return !this.liveRoutine && !!this.placeholderRoutine;
    },
    /** The viewed date's goals: the server's, else the last ones this device saw. */
    homeGoals() {
      if (this.goalsDate === this.date && Array.isArray(this.goals)) return this.goals;
      const day = homeDay(this.userEmail, this.date);
      return (day && day.goals) || [];
    },
    /** The points chip: the server's balance, else the last one this device saw. */
    homeXpBalance() {
      return this.xpBalance || homeXp(this.userEmail);
    },
    dayGoalItems() {
      return this.homeGoals
        .filter((goal) => goal && goal.period === 'day')
        .reduce((acc, goal) => acc.concat(goal.goalItems || []), []);
    },
    itemsByTask() {
      const map = {};
      this.dayGoalItems.forEach((item) => {
        if (!item || !item.taskRef) return;
        if (!map[item.taskRef]) map[item.taskRef] = [];
        map[item.taskRef].push(this.decorateItem(item));
      });
      return map;
    },
    rows() {
      return buildRoutineRows(this.tasklist, {
        now: this.now,
        itemsByTask: this.itemsByTask,
        isToday: this.isToday,
        isPastDay: this.isPastDay,
        focusId: this.resolvedFocusId,
      });
    },
    /**
     * Which routine the clock says is current.
     *
     * Derived from the tasklist, NOT from `rows`: `rows` is built with
     * `resolvedFocusId`, and resolving the focus through a row would make
     * rows → resolvedFocusId → rows a circular computed.
     */
    currentRoutineId() {
      if (!this.isToday) return '';
      const current = findCurrentRoutine(this.tasklist, this.now);
      return current ? current.id : '';
    },
    currentRow() {
      return this.rows.find((row) => row.isCurrent) || null;
    },
    /** An explicit focus wins; otherwise follow the clock. */
    resolvedFocusId() {
      if (this.focusRoutineId
        && this.tasklist.some((task) => task.id === this.focusRoutineId)) {
        return this.focusRoutineId;
      }
      if (this.currentRoutineId) return this.currentRoutineId;
      return this.tasklist.length ? this.tasklist[0].id : '';
    },
    focusIndex() {
      return this.rows.findIndex((row) => row.id === this.resolvedFocusId);
    },
    focusRow() {
      return this.rows[this.focusIndex] || null;
    },
    focusItems() {
      return (this.focusRow && this.focusRow.items) || [];
    },
    focusWindowInfo() {
      return focusWindow(this.rows, this.focusIndex, this.now, { isToday: this.isToday });
    },
    tickedCount() {
      return this.rows.filter((row) => row.ticked).length;
    },
    routinesLeft() {
      return this.rows.filter((row) => !row.ticked).length;
    },
    /**
     * The day's task count is the sum of each routine card's "x of y done":
     * y is the server's slot count (one task per 2 hours of the window, see
     * routineSlotCount) or the checklist length when that is larger.
     */
    dayDoneCount() {
      return this.rows.reduce((sum, row) => sum + row.doneCount, 0);
    },
    dayTotalCount() {
      return this.rows.reduce((sum, row) => sum + row.totalCount, 0);
    },
    /** "5 routines left · 7/9 tasks" — the large shells' header line, which the
        phone top bar now shows too. */
    daySummary() {
      return `${this.routinesLeft} routines left · ${this.dayDoneCount}/${this.dayTotalCount} tasks`;
    },
    showBackToNow() {
      return !!this.currentRoutineId && this.resolvedFocusId !== this.currentRoutineId;
    },
    emptyMessage() {
      if (this.preparingRoutine) return 'Setting today up…';
      if (this.loadError) {
        return "We couldn't load today's routine. Check your connection and pull to refresh.";
      }
      if (this.routineFirstLoad || this.routineLoading) return 'Loading today…';
      return 'No routine items yet. Add them in Routine Settings and today gets its shape.';
    },
    routineLoading() {
      const query = this.$apollo.queries.routineDate;
      return !!(query && query.loading);
    },

    // --- stimuli / streak -------------------------------------------------
    stimulusTotals() {
      return { D: this.countTotal('D'), K: this.countTotal('K'), G: this.countTotal('G') };
    },
    /**
     * Streak is not persisted anywhere yet, so it is stated from what this day
     * can actually prove: whether today clears the 3-tick bar.
     */
    streakDays() {
      return this.tickedCount >= STREAK_TICKS ? 1 : 0;
    },
    streakHint() {
      const left = STREAK_TICKS - this.tickedCount;
      return left <= 0
        ? `Today counts — ${this.tickedCount} routines ticked`
        : `Tick ${left} more routine${left === 1 ? '' : 's'} to count today`;
    },

    // --- agent ------------------------------------------------------------
    /**
     * The focused routine's agent stage, as the ring draws it. 'firing' comes
     * from the run, or from the taskRefs whose end event THIS page put on the
     * wire, which says it a moment earlier.
     */
    agentStage() {
      const id = this.resolvedFocusId;
      if (!id) return 'none';
      if (this.endEventFiring[id]) return 'firing';
      const status = this.effectiveAgentStatus(id) || 'none';
      // D-13: a run whose end event was due and never completed is not still
      // listening, and saying so is the only thing that told the user anything.
      if (status === 'listening' && this.runStalled(id)) return 'stalled';
      return status;
    },
    agentLive() {
      return AGENT_LIVE_STAGES.indexOf(this.agentStage) !== -1;
    },
    /** Neither working nor done — the stall needs its own branch everywhere. */
    agentStalled() {
      return this.agentStage === 'stalled';
    },
    /** Today's start or end event was refused or never answered. */
    agentFailed() {
      return this.agentStage === 'failed';
    },
    /** Any of today's routines has an agent mid-run (badge running/listening/firing). */
    anyAgentLiveToday() {
      if (!this.isToday) return false;
      return this.tasklist.some((task) => {
        const status = this.effectiveAgentStatus(task.id);
        return status === 'running' || status === 'listening' || status === 'firing';
      });
    },
    agentRingMs() {
      const stage = agentStageOf(this.agentStage);
      return stage ? stage.ringMs : 1800;
    },
    agentFinished() {
      return this.agentStage === 'finished';
    },
    miniColor() {
      const stage = agentStageOf(this.agentStage);
      return (this.agentLive || this.agentStalled || this.agentFailed) && stage ? stage.color : '#4CAF50';
    },
    miniGlyph() {
      const stage = agentStageOf(this.agentStage);
      return (this.agentLive || this.agentStalled || this.agentFailed) && stage ? stage.glyph : 'check';
    },
    miniTitle() {
      if (this.agentLive) return 'Agent working';
      if (this.agentStalled) return 'Agent run stalled — tap to retry or cancel it';
      if (this.agentFailed) return 'Agent run failed — tap to try again';
      if (this.agentFinished) return 'View agent result';
      return 'Ticked';
    },
    actionRedeemCost() {
      return this.redeemCostForTask(this.focusRow);
    },
    displayGoals() {
      return this.homeGoals;
    },
    /** Open items on the focused routine — the action sheet's hint line. */
    focusOpenItemCount() {
      return this.focusItems.filter((item) => item && !item.isComplete).length;
    },
    /**
     * The goal item the focused routine is already locked in on — the sheet's
     * LOCKED IN row.
     *
     * Resolved through `findFirstGoalIdForRoutine`, which is the SAME function
     * the agent dispatch reads for `{goalId}` (see `onStartAgent` and
     * `agentStart`'s `readGoalId`), so the row the sheet shows and the row the
     * agent is handed cannot be two different items. `null` when the routine has
     * nothing on it yet, and the sheet is the plain create form.
     */
    focusLockedItem() {
      const row = this.focusRow;
      if (!row) return null;
      const goalId = this.findFirstGoalIdForRoutine(row.id);
      if (!goalId) return null;
      const found = this.dayGoalItems
        .find((item) => item && String(item.id) === String(goalId));
      if (!found) return null;
      return {
        id: found.id,
        body: found.body,
        contribution: found.contribution || '',
        isComplete: !!found.isComplete,
      };
    },

    // --- goal-item page ---------------------------------------------------
    /**
     * The item the sheet is showing, resolved from the live list every render.
     *
     * The sheet edits the item, so it has to read the same entity the checklist
     * does; holding the object captured at tap time would freeze the title, the
     * subtasks and the tick state at that moment.
     */
    openGoalItem() {
      if (!this.openGoalItemId) return null;
      const found = this.dayGoalItems
        .find((item) => item && String(item.id) === String(this.openGoalItemId));
      return found ? this.decorateItem(found) : null;
    },
    /** The Goal document the open item lives in — the mutation's `date`. */
    openGoalItemDate() {
      const owner = this.homeGoals.find((goal) => goal
        && goal.period === 'day'
        && (goal.goalItems || [])
          .some((item) => item && String(item.id) === String(this.openGoalItemId)));
      return (owner && owner.date) || this.date;
    },
    goalSheetPeriodLabel() {
      return `Day goal · ${moment(this.openGoalItemDate, 'DD-MM-YYYY').format('D MMM YYYY')}`;
    },
    goalSheetRoutineLabel() {
      const item = this.openGoalItem;
      if (!item || !item.taskRef) return 'Inbox';
      const row = this.rows.find((r) => String(r.id) === String(item.taskRef));
      if (!row) return 'Inbox';
      return row.time ? `${row.name} · ${row.time}` : row.name;
    },
    /**
     * The parent goal's own words, not its id. `goalRef` holds the id of a goal
     * item one period up, so the label is a lookup — and the lookup can miss
     * (the week goal may not be in the day read), in which case the row says
     * "not linked" rather than printing a Mongo id at the user.
     */
    goalSheetGoalRefLabel() {
      const item = this.openGoalItem;
      if (!item || !item.goalRef) return '';
      const parent = this.homeGoals
        .filter((goal) => goal && goal.period !== 'day')
        .reduce((acc, goal) => acc.concat(goal.goalItems || []), [])
        .find((candidate) => candidate && String(candidate.id) === String(item.goalRef));
      return parent ? parent.body : '';
    },
    goalSheetDateLabel() {
      const target = moment(this.openGoalItemDate, 'DD-MM-YYYY');
      const prefix = target.format('DD-MM-YYYY') === this.todayDate ? 'Today · ' : '';
      return `${prefix}${target.format('ddd D MMM')}`;
    },
    /**
     * Today / Tomorrow / the coming Monday. Moving an item is `updateGoalItem`
     * with a different `date`, which relocates the subdocument and keeps its id;
     * a past day is locked instead (see the sheet's Date row).
     */
    /**
     * Only a COMPLETED item on a past day is read-only. An open one keeps its
     * date chips so a missed item can be carried to today (packages/design
     * HANDOFF, past-day rule) — the chat's move refusal points at these chips.
     */
    goalSheetDateLocked() {
      return this.isPastDay && !!(this.openGoalItem && this.openGoalItem.isComplete);
    },
    goalSheetDateOptions() {
      const today = moment(this.todayDate, 'DD-MM-YYYY');
      const current = this.openGoalItemDate;
      const picks = DATE_PICKS.map((pick) => {
        const date = today.clone().add(pick.days, 'days').format('DD-MM-YYYY');
        return {
          key: pick.key, label: pick.label, date, active: date === current,
        };
      });
      const monday = today.clone().add(1, 'week').startOf('isoWeek');
      const mondayDate = monday.format('DD-MM-YYYY');
      if (!picks.some((pick) => pick.date === mondayDate)) {
        picks.push({
          key: 'monday',
          label: monday.format('ddd'),
          date: mondayDate,
          active: mondayDate === current,
        });
      }
      return picks;
    },
    goalSheetRewardMeta() {
      const item = this.openGoalItem;
      if (!item || !item.reward) return '';
      const agent = this.$agent.getByTaskRef(String(item.taskRef || ''));
      const name = (agent && agent.name) || 'An agent';
      const written = agent && ((agent.run && agent.run.rewardAt) || agent.lastRunAt);
      const at = written ? moment(Number(written) || written).format('D MMM HH:mm') : 'end event';
      return `Updated by ${name} · end event · ${at}`;
    },
    goalSheetRewardNew() {
      const item = this.openGoalItem;
      return !!(item && item.reward && !this.rewardSeen[item.id]);
    },
    /**
     * The tag vocabulary the goal-item page suggests from: everything already in
     * use on the day's items and on the routines, plus whatever the user has
     * typed before. `buildTagUniverse` adds every ancestor prefix, so `area:` can
     * be drilled into even when only leaves are in use.
     */
    tagUniverse() {
      const fromItems = this.dayGoalItems
        .reduce((acc, item) => acc.concat((item && item.tags) || []), []);
      const fromRoutines = this.tasklist
        .reduce((acc, task) => acc.concat((task && task.tags) || []), []);
      let remembered = [];
      try {
        remembered = JSON.parse(localStorage.getItem('userTags') || '[]') || [];
      } catch (e) {
        remembered = [];
      }
      return buildTagUniverse(fromItems, fromRoutines, remembered);
    },
    /** How many of the day's items carry each tag — the dropdown's "3 goals". */
    tagUsage() {
      const usage = {};
      this.dayGoalItems.forEach((item) => {
        ((item && item.tags) || []).forEach((tag) => {
          usage[tag] = (usage[tag] || 0) + 1;
        });
      });
      return usage;
    },

    // --- inbox ------------------------------------------------------------
    /**
     * The day's goal items with no routine.
     *
     * Derived from the page's own `optimizedDailyGoals` read, not a second query:
     * the focus card groups the same list by `taskRef`, so these are exactly the
     * items it drops on the floor (§6b). It is scoped to the selected day, which
     * is the limit of what the server can answer — there is no query that filters
     * on "taskRef unset" across dates.
     */
    inboxItems() {
      return this.dayGoalItems
        .filter((item) => item && !item.taskRef && !item.isComplete)
        .map((item) => ({
          ...item,
          meta: item.createdAt
            ? `Added ${moment(Number(item.createdAt) || item.createdAt).format('ddd HH:mm')}`
            : 'No routine yet',
        }));
    },
    inboxCount() {
      return this.inboxItems.length + this.inboxPendingCount;
    },
    /** Routines carry the goalRef an Inbox item inherits when it lands on one. */
    inboxRoutines() {
      return this.rows.map((row) => ({
        id: row.id,
        name: row.name,
        time: row.time,
        goalRef: this.goalRefForRoutine(row.id),
      }));
    },
    inboxTargetRoutine() {
      const target = this.currentRow || this.focusRow;
      if (!target) return null;
      return {
        id: target.id,
        name: target.name,
        time: target.time,
        goalRef: this.goalRefForRoutine(target.id),
      };
    },

    // --- skip day ---------------------------------------------------------
    isSkippedDay() {
      return !!(this.dayRoutine && this.dayRoutine.skip);
    },
    /** The optimistic half of the week strip's pause overlay. */
    skippedDates() {
      return this.isSkippedDay ? [this.date] : [];
    },
    skipDayLabel() {
      return moment(this.todayDate, 'DD-MM-YYYY').format('dddd, D MMMM');
    },

    // --- cascade ----------------------------------------------------------
    cascadeGoalItemId() {
      if (this.period === 'day') return '';
      const item = pickCascadeItem({
        goals: this.homeGoals, period: this.period, focusRow: this.focusRow,
      });
      return item ? item.id : '';
    },
    cascade() {
      if (this.period === 'day') return null;
      return buildCascade({
        period: this.period,
        goals: this.homeGoals,
        focusRow: this.focusRow,
        date: this.date,
        children: this.cascadeChildren || [],
      });
    },

    // --- child props ------------------------------------------------------
    cardProps() {
      return {
        routine: this.focusRow,
        endTime: this.focusWindowInfo.endTime,
        statusLabel: this.focusWindowInfo.statusLabel,
        statusColor: this.focusWindowInfo.statusColor,
        leftLabel: this.focusWindowInfo.leftLabel,
        // Every shell: the phone's deck header (and its "N OF M TICKED" bar) is
        // gone, so the card's status row carries it everywhere, as on desktop.
        showBackToNow: this.showBackToNow,
        elapsedPct: this.focusWindowInfo.elapsedPct,
        items: this.focusItems,
        doneCount: this.focusRow ? this.focusRow.doneCount : 0,
        totalCount: this.focusRow ? this.focusRow.totalCount : 0,
        period: this.period,
        checklistOpen: this.checklistOpen,
        agentStage: this.agentStage,
        agentName: (this.chatAgent && this.chatAgent.name) || '',
        variant: this.shell,
        showResultLink: this.agentFinished,
        cascade: this.cascade,
        loading: this.showGoalsSkeleton,
        flying: !!this.fly,
        skipped: this.isSkippedDay,
        canAdd: !this.isPastDay,
      };
    },
    cardHandlers() {
      return {
        action: this.onRingAction,
        'toggle-item': this.toggleItem,
        'open-item': this.openItem,
        'add-task': this.openAiSearch,
        'set-period': this.setPeriod,
        'toggle-checklist': this.toggleChecklist,
        'back-to-now': this.backToNow,
        'open-result': this.openAgentResult,
        'retry-agent': this.retryAgent,
        'open-transcript': this.openTranscript,
      };
    },
    chatProps() {
      return {
        date: this.date,
        routine: this.focusRow,
        endTime: this.focusWindowInfo.endTime,
        statusLabel: this.focusWindowInfo.statusLabel,
        goalItems: this.focusItems,
        scores: this.stimulusTotals,
        // The "Before you start" brief offers to add to today's checklist, so
        // it must not render on a day that can no longer take one.
        isPastDay: this.isPastDay,
        // On the phone the thread scrolls with the card's checklist.
        sharedScroller: this.shell === 'phone',
        neighbourRefs: [this.rows[this.focusIndex - 1], this.rows[this.focusIndex + 1]]
          .filter((row) => this.focusIndex >= 0 && row)
          .map((row) => row.id),
        agent: this.chatAgent,
      };
    },
    /**
     * The focused routine's agent, as the chat is told about it: its name and
     * the ring's stage, or one of the two reasons `runAgentFromChat` refuses
     * (another day, a 0-point routine), so the reply can say why up front.
     * null when the routine has no agent to start.
     */
    chatAgent() {
      const row = this.focusRow;
      if (!row) return null;
      const agent = this.$agent.getByTaskRef(row.id);
      if (!agent || !agent.startEvent || !agent.startEvent.value) return null;
      const task = this.tasklist.find((t) => t.id === row.id);
      let stage = this.agentStage;
      if (!this.isToday) stage = 'closed';
      else if (task && !(Number(task.points) > 0)) stage = 'no_points';
      return { name: agent.name || 'Agent', stage };
    },
    chatHandlers() {
      return {
        'toggle-item': this.toggleItem,
        'complete-item': this.completeItemFromChat,
        'items-created': this.onChatItemsCreated,
        // A deferred item leaves this day's list, and list membership is the one
        // thing the entity-level write cannot express — same as the goal sheet's
        // `move-date`.
        'items-moved': this.refetchGoals,
        'run-agent': this.runAgentFromChat,
      };
    },
    chatSubline() {
      if (this.agentLive) return 'Agent working on this routine…';
      if (!this.focusRow) return '';
      return `${this.focusRow.doneCount} of ${this.focusRow.totalCount} done · ${this.focusWindowInfo.leftLabel}`;
    },
    /**
     * The chat opens once the routine has been checked off. Before that the
     * card's own controls (tick, Break it down, Add task) are the way to work
     * the routine, and the thread stays shut so it cannot be used to talk
     * around doing it.
     */
    chatDisabled() {
      return !(this.focusRow && this.focusRow.ticked);
    },
    composerPlaceholder() {
      if (!this.focusRow) return 'Message this routine…';
      if (this.chatDisabled) return `Check off ${this.focusRow.name} to chat…`;
      return `Message ${this.focusRow.name}…`;
    },
    showGoalsSkeleton() {
      const loading = this.$apollo.queries.goals && this.$apollo.queries.goals.loading;
      const hasData = this.homeGoals.length > 0;
      // Also while another day's goals load: `goals` still holds the last day's.
      return !!loading && (this.goalsFirstLoad || this.goalsDate !== this.date) && !hasData;
    },
    headerRingSize() {
      return HEADER_RING_SIZE;
    },
    /**
     * The strip is the design's 80px, not whatever the cells add up to (they
     * measure 73px). It is always shown — the grab-handle reveal was removed on
     * the owner's call, so there is no open/closed state any more.
     */
    weekStripStyle() {
      const px = `${WEEK_STRIP_OPEN_PX}px`;
      return { height: px, maxHeight: px };
    },

    // --- tour -------------------------------------------------------------
    tourSteps() {
      return homeTourSteps(this.shell);
    },
    /**
     * Only over a settled Home: the server's day (a placeholder can still
     * change under the spotlight) with nothing else open or about to open. A
     * push that opens a sheet therefore wins, and the tour waits its turn.
     */
    tourOpen() {
      return this.tourDue
        && !!this.liveRoutine && !!this.focusRow && !this.showGoalsSkeleton
        && !this.$route.params.action
        && !this.drawerOpen && !this.actionSheetOpen && !this.inboxOpen
        && !this.skipSheetOpen && !this.paywallDrawerOpen && !this.openGoalItemId;
    },

    // --- nav --------------------------------------------------------------
    navItems() {
      return FOCUS_NAV.map((item) => ({
        ...item,
        active: this.$route.path === item.route || this.$route.path.startsWith(`${item.route}/`),
      }));
    },
    activeNavRoute() {
      const active = this.navItems.find((item) => item.active);
      return active ? active.route : null;
    },
    /**
     * The chassis More list — the same rows every other page's avatar drawer
     * shows. The four tabs are already in the bottom nav one thumb away, so
     * the drawer never repeats them.
     */
    timingWindow() {
      return drawerWindow(this.todayDate);
    },
    drawerNavItems() {
      return MORE_NAV.map((item) => ({
        ...item,
        active: this.$route.path === item.route,
      }));
    },

    // --- fly --------------------------------------------------------------
    flyRingStyle() {
      const f = this.fly;
      return {
        left: `${f.left}px`,
        top: `${f.top}px`,
        width: `${f.size}px`,
        height: `${f.size}px`,
        '--dx': `${f.dx}px`,
        '--dy': `${f.dy}px`,
        '--s': String(f.scale),
      };
    },
    flyTitleStyle() {
      const f = this.fly;
      return {
        left: `${f.tLeft}px`,
        top: `${f.tTop}px`,
        '--dx': `${f.tDx}px`,
        '--dy': `${f.tDy}px`,
        // 19px card title down to the 12px header name.
        '--s': String(12 / 19),
      };
    },
  },
  watch: {
    'routineDate.tasklist': {
      handler(tasklist) {
        this.$currentTask.setTasklist(tasklist || []);
        if (tasklist && tasklist.length) {
          this.routineFirstLoad = false;
          // The day's area/project AI context. Kicked off from here and not
          // `mounted()` because the routine list arrives asynchronously, and
          // the tags we build context for live on those routines.
          this.startDashboardCaching();
          if (this.canMaintainPassWait) this.setPassedWait();
        }
      },
      immediate: true,
    },
    currentRow: {
      handler(row) {
        this.$currentTask.setCurrentTask(row || {});
      },
      immediate: true,
    },
    actionSheetOpen(isOpen) {
      if (isOpen) this.actionSheetKey += 1;
    },
    // Switching the focused routine switches the chat thread, and the thread
    // must open at its newest message.
    resolvedFocusId() {
      this.chatText = '';
      this.checklistOpen = true;
      this.$nextTick(() => {
        if (this.$refs.card && this.$refs.card.scrollToBottomSoon) {
          this.$refs.card.scrollToBottomSoon();
        }
      });
    },
    rows: {
      handler() {
        this.maybeDispatchRouteAction();
      },
      immediate: true,
    },
    '$route.params.action': function watchRouteAction() {
      this.maybeDispatchRouteAction();
    },
    tourOpen(isOpen) {
      if (isOpen) this.trackUserInteraction('home_tour_started', 'view', { shell: this.shell });
    },
  },
  mounted() {
    this.trackPageView('routine-focus');
    // Which transcripts have already been read. The NEW pill is about the user,
    // not about this page load, so it survives a reload.
    try {
      const seen = JSON.parse(localStorage.getItem(REWARD_SEEN_KEY) || '[]') || [];
      this.rewardSeen = seen.reduce((acc, id) => ({ ...acc, [id]: true }), {});
    } catch (e) {
      this.rewardSeen = {};
    }
    this.scheduleTour();
    this.$agent.fetchAll();
    // Once the day, its goal items and the agents are all in, close any run
    // left listening with its counter full (see fireDueEndEvents).
    let swept = false;
    const unwatchDue = this.$watch(
      () => this.tasklist.length > 0 && this.dayGoalItems.length > 0 && this.$agent.agents.length > 0,
      (ready) => {
        if (!ready || swept) return;
        swept = true;
        this.$nextTick(() => {
          if (unwatchDue) unwatchDue();
          this.fireDueEndEvents();
        });
      },
      { immediate: true },
    );

    eventBus.$on(EVENTS.REFETCH_DAILY_GOALS, this.refetchGoals);
    eventBus.$on(EVENTS.GOAL_ITEM_CREATED, this.refetchGoals);
    eventBus.$on(EVENTS.TASK_CREATED, this.refetchGoals);
    eventBus.$on(EVENTS.GOALS_SAVED, this.refetchGoals);
    // An agent's status moving (start sent, listening, finished, failed) is the
    // moment its contribution / reward may have landed on the goal item.
    eventBus.$on(EVENTS.AGENT_STATUS_CHANGED, this.onAgentStatusChanged);
    eventBus.$on(EVENTS.AGENT_EVENT_SETTLED, this.onAgentEventSettled);
    // The points chip lives in this page's own top bar now, so this page owns
    // re-reading it. Earnings are settled server-side, so a tick changes the
    // balance without the mutation ever returning it.
    eventBus.$on(EVENTS.ROUTINE_TICKED, this.refetchXpBalance);
    eventBus.$on(EVENTS.XP_REDEEMED, this.refetchXpBalance);

    this.startIntelligentRefresh({
      interval: 30 * 1000,
      onDayChange: this.handleDayChange,
      onRoutineCheck: this.handleRoutineItemCheck,
    });

    // Re-evaluate the current routine every minute; the focus follows the clock.
    this.nowTimerId = setInterval(() => {
      this.now = moment();
    }, 60 * 1000);
  },
  beforeDestroy() {
    clearTimeout(this.composerBlurTimer);
    eventBus.$off(EVENTS.REFETCH_DAILY_GOALS, this.refetchGoals);
    eventBus.$off(EVENTS.GOAL_ITEM_CREATED, this.refetchGoals);
    eventBus.$off(EVENTS.TASK_CREATED, this.refetchGoals);
    eventBus.$off(EVENTS.GOALS_SAVED, this.refetchGoals);
    eventBus.$off(EVENTS.AGENT_STATUS_CHANGED, this.onAgentStatusChanged);
    eventBus.$off(EVENTS.AGENT_EVENT_SETTLED, this.onAgentEventSettled);
    eventBus.$off(EVENTS.ROUTINE_TICKED, this.refetchXpBalance);
    eventBus.$off(EVENTS.XP_REDEEMED, this.refetchXpBalance);
    this.stopIntelligentRefresh();
    if (this.nowTimerId) clearInterval(this.nowTimerId);
    if (this.flyTimer) clearTimeout(this.flyTimer);
    if (this.routeSettleTimer) clearTimeout(this.routeSettleTimer);
    clearTimeout(this.tourTimer);
  },
  methods: {
    drawerTiming,
    // =====================================================================
    // Home tour
    // =====================================================================
    /** Owed to a new user by the setup wizard, or asked for from About. */
    scheduleTour() {
      const asked = !!this.$route.query.tour;
      // Off the URL at once, so a reload or Back does not replay it.
      if (asked) this.$router.replace('/home').catch(() => {});
      if (!asked && !isHomeTourOwed(this.userEmail)) return;
      this.tourTimer = setTimeout(() => {
        this.tourDue = true;
      }, TOUR_DELAY_MS);
    },
    onTourClose({ completed, step }) {
      this.tourDue = false;
      settleHomeTour();
      this.trackUserInteraction(
        completed ? 'home_tour_completed' : 'home_tour_skipped',
        'button_click',
        { step, shell: this.shell },
      );
    },
    // =====================================================================
    // Navigation / shell
    // =====================================================================
    goTo(route) {
      if (!route || this.$route.path === route) return;
      this.$router.push(route).catch(() => {});
    },
    onDrawerNavigate(item) {
      this.drawerOpen = false;
      this.goTo(item.route);
    },
    /** The tablet/desktop shell's nav, More list and drawer all emit here. */
    onShellNavigate(key, item) {
      this.goTo(item && item.route);
    },
    /**
     * Another day opens on the routine in view, so what was left open on it is
     * a tap away. Today follows the clock again.
     */
    handleDateSelected(newDate) {
      this.focusRoutineId = newDate === this.todayDate ? '' : this.resolvedFocusId;
      this.date = newDate;
      this.period = 'day';
    },
    toggleChecklist() {
      this.checklistOpen = !this.checklistOpen;
    },
    setPeriod(period) {
      this.period = period;
    },
    setFocus(routineId) {
      if (routineId) this.focusRoutineId = routineId;
    },
    focusPrev() {
      if (this.focusIndex > 0) this.focusRoutineId = this.rows[this.focusIndex - 1].id;
    },
    focusNext() {
      if (this.focusIndex < this.rows.length - 1) {
        this.focusRoutineId = this.rows[this.focusIndex + 1].id;
      }
    },
    backToNow() {
      this.focusRoutineId = this.currentRoutineId;
    },
    /**
     * "Add task" opens the AI search modal (App.vue mounts it; the event bus
     * reaches it). Goals and Year Goals add with the goal-item create sheet;
     * Home keeps the modal for its AI-enhanced task creation.
     *
     * The modal files a task under today or later, so a day that is over must
     * not open it: the task would land on a different day than the one in view.
     */
    openAiSearch() {
      if (this.isPastDay) return;
      // Preselect the routine being VIEWED, not the one the clock says is
      // current — otherwise a task added from another routine's card is
      // silently filed under the current routine.
      eventBus.$emit(EVENTS.OPEN_AI_SEARCH, { mode: 'add', taskRef: this.resolvedFocusId || '' });
    },
    refetchGoals() {
      if (this.$apollo.queries.goals) this.$apollo.queries.goals.refetch();
    },
    refetchXpBalance() {
      if (this.$apollo.queries.xpBalance) this.$apollo.queries.xpBalance.refetch();
    },
    /**
     * Pull to refresh: re-read the day from the network — the routine, its
     * goal items, the points chip, the week strip's rings and the open chat
     * thread. `refetch()` is network-only; an optimistic tick still in flight is
     * protected by the pending-entity guard link (utils/cacheGuard.js), which
     * keeps the guarded fields over whatever this read returns.
     */
    async pullRefresh() {
      if (this.refreshing) return;
      this.refreshing = true;
      const queries = ['routineDate', 'goals', 'xpBalance', 'cascadeChildren']
        .map((name) => this.$apollo.queries[name])
        .filter((query) => query && !query.skip && typeof query.refetch === 'function');
      const reads = queries.map((query) => query.refetch());
      if (this.$refs.chat && this.$refs.chat.refetch) reads.push(this.$refs.chat.refetch());
      // Agents too: a run started on another device shows here only once the
      // agent is re-read.
      if (this.$agent && this.$agent.fetchAll) reads.push(this.$agent.fetchAll());
      // A cached day comes back in a few ms; hold the spinner long enough to
      // be seen, or the pull looks like it did nothing.
      reads.push(new Promise((resolve) => { setTimeout(resolve, PULL_MIN_SPIN_MS); }));
      eventBus.$emit(EVENTS.DASHBOARD_REFRESH);
      try {
        await Promise.all(reads);
        this.loadError = false;
        this.fireDueEndEvents();
      } catch (error) {
        console.error('[RoutineFocus] pull-to-refresh failed:', error);
      } finally {
        this.refreshing = false;
      }
    },

    // =====================================================================
    // Checklist rows
    // =====================================================================
    /**
     * Add the display flags the checklist row needs: READY marks the goal item
     * an assigned agent works against ONCE the agent has written its
     * contribution to it — not merely because an agent is assigned or its
     * status changed — and `hasReward` means a saved end-event transcript is
     * available.
     */
    decorateItem(item) {
      const subTasks = item.subTasks || [];
      return {
        ...item,
        ready: !item.isComplete && this.isAgentTargetItem(item)
          && !!(item.contribution && String(item.contribution).trim()),
        hasReward: !!item.reward,
        subTotal: subTasks.length,
        subDone: subTasks.filter((sub) => sub && sub.isComplete).length,
      };
    },
    isAgentTargetItem(item) {
      if (!item || !item.taskRef) return false;
      const agent = this.$agent.getByTaskRef(item.taskRef);
      if (!agent) return false;
      return String(this.findFirstGoalIdForRoutine(item.taskRef)) === String(item.id);
    },
    findFirstGoalIdForRoutine(taskId) {
      if (!taskId) return null;
      const item = this.dayGoalItems.find((gi) => gi.taskRef === taskId);
      return item ? item.id : null;
    },
    /** The parent goal an item under this routine rolls up into. */
    goalRefForRoutine(taskId) {
      if (!taskId) return '';
      const sibling = this.dayGoalItems
        .find((item) => item && String(item.taskRef) === String(taskId) && item.goalRef);
      return (sibling && sibling.goalRef) || '';
    },
    openItem(item) {
      if (item && item.id) this.openGoalItemId = String(item.id);
    },
    closeGoalItem() {
      this.openGoalItemId = '';
    },
    /**
     * The status pill. It does NOT close the sheet: the pill is the item's state
     * made visible, so the useful thing is to watch it change — closing would
     * hide the only confirmation the gesture has.
     */
    toggleOpenGoalItem(item) {
      if (item) this.toggleItem(item);
    },
    markRewardSeen(item) {
      if (!item || !item.id || this.rewardSeen[item.id]) return;
      this.rewardSeen = { ...this.rewardSeen, [item.id]: true };
      try {
        localStorage.setItem(REWARD_SEEN_KEY, JSON.stringify(Object.keys(this.rewardSeen)));
      } catch (e) {
        // A full or disabled storage costs the NEW pill its memory, nothing more.
      }
    },
    /**
     * A goal-item write landed.
     *
     * Entity-level writes need nothing here — Apollo has already updated every
     * query holding the id. A refetch is only for the ops that change LIST
     * MEMBERSHIP (a delete, a move to another day, a new subtask), which is the
     * one thing an entity patch cannot express in Apollo 2.x.
     */
    onGoalItemChanged(event) {
      const op = event && event.op;
      const affectsList = ['delete', 'move-date', 'add-subtask', 'delete-subtask'];
      if (affectsList.indexOf(op) >= 0) this.refetchGoals();
    },

    // =====================================================================
    // Skip day
    // =====================================================================
    /**
     * A long press (or right-click) on today's cell. The strip swallows the click
     * that follows, so the gesture opens the sheet instead of also selecting the
     * day.
     */
    onDayLongPress(date) {
      if (date !== this.todayDate) return;
      if (this.date !== this.todayDate) this.handleDateSelected(this.todayDate);
      this.skipSheetOpen = true;
    },
    onSkipChanged({ skip, reason }) {
      if (this.$apollo.queries.routineDate) this.$apollo.queries.routineDate.refetch();
      eventBus.$emit(EVENTS.DASHBOARD_REFRESH);
      // `skipRoutine` has no `reason` argument and `Routine` has no field for one,
      // so the reason is kept where the day's other events are kept: the routine
      // thread. That is a real record, not a label dropped on the floor.
      this.postChatEvent({
        text: skip
          ? `Day skipped${reason ? ` · ${reason}` : ''}`
          : 'Skip undone — routines are back on',
        tone: skip ? 'orange' : 'green',
        icon: skip ? 'pause_circle' : 'play_circle',
        taskRef: this.resolvedFocusId,
      });
      this.$notify({
        title: skip ? 'Today skipped' : 'Skip undone',
        text: skip
          ? 'Streak safe · long-press today to undo'
          : 'Routines are back on for today',
        group: 'notify',
        type: 'success',
        duration: 3000,
      });
    },
    /**
     * Ticks are refused on a skipped day rather than silently banking points
     * against a day the user has declared off.
     */
    blockedBySkip() {
      if (!this.isSkippedDay) return false;
      this.$notify({
        title: 'Today is skipped',
        text: 'Routines are paused · long-press today in the week strip to undo',
        group: 'notify',
        type: 'info',
        duration: 3000,
      });
      return true;
    },
    openTranscript(item) {
      if (item && item.reward) {
        this.$agent.showSavedResult(item.taskRef || item.id, item.reward);
      }
    },
    openAgentResult() {
      const id = this.resolvedFocusId;
      if (!id) return;
      // A live run leaves its result in memory; after a reopen only the saved
      // transcript is left, so show that instead of an empty sheet (D-16).
      if (!this.$agent.lastResultByRoutineId[id] && this.taskAgentReward(id)) {
        this.$agent.showSavedResult(id, this.taskAgentReward(id));
        return;
      }
      this.$agent.openResultModal(id);
    },

    toggleItem(item) {
      if (!item || !item.id) return;
      const nextComplete = !item.isComplete;
      // One tick, one write. A second toggle that lands while the first is
      // still in flight (seen after closing the AI search modal) carries the
      // same stale `isComplete`, so it asked for the same state again — and
      // its `.then` posted "all done" and fired the end event a second time.
      // Only a repeat of the SAME target is dropped: unticking straight back
      // still goes through, and nothing is disabled while the write is out.
      if (!this.togglesInFlight) this.togglesInFlight = {};
      if (this.togglesInFlight[item.id] === nextComplete) return;
      const settle = () => {
        if (this.togglesInFlight[item.id] === nextComplete) delete this.togglesInFlight[item.id];
      };
      const goal = this.homeGoals.find((g) => g
        && g.period === 'day'
        && (g.goalItems || []).some((gi) => gi.id === item.id));

      // K.earned on the routine task and the week aggregate are not part of the
      // completeGoalItem response, so they are still written imperatively.
      if (item.taskRef) {
        const client = this.$apollo.provider.defaultClient;
        updateRoutineTaskKEarnedInCache(client, {
          date: this.date, taskId: item.taskRef, isComplete: nextComplete,
        });
        updateWeekStimuliKInCache(client, {
          date: this.date, taskId: item.taskRef, isComplete: nextComplete,
        });
      }

      this.togglesInFlight[item.id] = nextComplete;
      this.$goals
        .completeGoalItem({
          id: item.id,
          period: 'day',
          date: (goal && goal.date) || this.date,
          taskRef: item.taskRef,
          isComplete: nextComplete,
          isMilestone: !!item.isMilestone,
          dayDate: this.date,
        })
        .then(() => {
          settle();
          eventBus.$emit(EVENTS.ROUTINE_TICKED);
          if (nextComplete) this.onItemCompleted(item);
          if (this.$apollo.queries.goals) this.$apollo.queries.goals.refetch();
        })
        .catch(() => {
          settle();
          this.notifyGeneric();
        });
    },
    /** The chat's "done with …" intent goes through the same path as a tap. */
    completeItemFromChat(item) {
      if (item && !item.isComplete) this.toggleItem(item);
    },
    onItemCompleted(item) {
      const row = this.rows.find((r) => r.id === item.taskRef);
      const left = row ? Math.max(row.totalCount - row.doneCount - 1, 0) : 0;
      this.postChatEvent({
        text: `${item.body} · ${left ? `${left} left` : 'all done'}`,
        tone: 'green',
        icon: 'task_alt',
        taskRef: item.taskRef,
      });
      if (row) {
        this.$notify({
          title: `"${item.body}" complete`,
          // The tick credits Discipline, not the routine's label (D-02).
          text: `Counts toward ${row.name} · tick the routine to earn ${TICK_STIMULUS} +${Math.round(row.points || 0)}`,
          group: 'notify',
          type: 'success',
          duration: 3000,
        });
      }
      this.$nextTick(() => this.maybeFireAgentEndEvent(item.taskRef, item.id));
    },
    onChatItemsCreated() {
      if (this.$apollo.queries.goals) this.$apollo.queries.goals.refetch();
    },

    // =====================================================================
    // Chat
    // =====================================================================
    sendChat(text) {
      if (this.$refs.chat) this.$refs.chat.send(text);
      this.chatText = '';
    },
    /**
     * Focusing the composer gives the thread the height. On the phone the card
     * and the thread share one column, so the checklist folds as well; in the
     * tablet/desktop panes they are side by side and only the "Before you
     * start" brief collapses (design handoff § "Areas and projects live in
     * chat" — `chatFocus` vs `chatFocusLg`).
     */
    onComposerFocus(collapseChecklist) {
      clearTimeout(this.composerBlurTimer);
      // Phone only: the tab bar steps aside for the keyboard.
      if (collapseChecklist) this.composerFocused = true;
      if (collapseChecklist) this.checklistOpen = false;
      if (this.$refs.chat) this.$refs.chat.collapseBrief();
    },
    onComposerBlur() {
      // Deferred: a tap on Send blurs the input first, and bringing the tab bar
      // back in the same frame would shift the button out from under the tap.
      clearTimeout(this.composerBlurTimer);
      this.composerBlurTimer = setTimeout(() => { this.composerFocused = false; }, 200);
    },
    /**
     * The routine's coach card, once the server has the tick. The routine and
     * its window are named here because the deck may have been swiped on, and
     * the card belongs to the routine that was ticked.
     */
    askForInsight(task, date) {
      const { chat } = this.$refs;
      if (!chat) return;
      const index = this.rows.findIndex((row) => row.id === task.id);
      chat.requestInsight({
        routine: this.rows[index] || task,
        date,
        endTime: focusWindow(this.rows, index, this.now, { isToday: this.isToday }).endTime,
      });
    },
    postChatEvent(payload) {
      if (this.$refs.chat) this.$refs.chat.postEvent(payload);
    },

    // =====================================================================
    // Tick ring
    // =====================================================================
    /**
     * The ring's one entry point.
     *
     * An unticked routine ALWAYS opens the sheet — it never ticks through.
     *
     * It used to tick directly unless the routine was `isCurrent` or redeemable,
     * which quietly removed the agent from most of the day: `wait` is cleared
     * `PROACTIVE_START_TIME` minutes before a routine starts and `passed` is only
     * stamped `TIMES_UP_TIME` minutes after, so a routine can be perfectly
     * startable — enabled ring, alarm glyph — while a different one is the clock's
     * current. Tapping it banked the tick with no way to say "start the agent
     * too", and nothing on screen said which goal item had just been completed.
     * That is also what the classic dashboard did (`DashBoard.checkDialogClick`):
     * every startable circle opened a modal, and the modal was the only place an
     * agent could be started.
     *
     * `buttonDisabled` is the one refusal, and it is the same rule the button's
     * own `:disabled` uses — a passed-and-locked or still-waiting routine has
     * nothing to start, so a sheet whose Start Task could not act would be a lie.
     */
    onRingAction() {
      const row = this.focusRow;
      if (!row) return;
      if (row.ticked) {
        this.onMiniClick();
        return;
      }
      if (row.buttonDisabled) return;
      if (this.blockedBySkip()) return;
      // Affordability BEFORE the sheet, as the dashboard had it: Start Task can
      // create a goal item and only then redeem, so an unaffordable redeem must
      // be stopped here or the failure strands an orphan item on an unticked
      // routine — and takes its Build Agent path with it.
      if (row.redeemable && !this.canAffordRedeem(row)) {
        this.paywallCost = this.getRedeemCost(row);
        this.paywallDrawerOpen = true;
        return;
      }
      this.actionSheetOpen = true;
    },
    /**
     * The header mini-ring (and a ticked card ring).
     *
     * NOT an untick: `tickRoutineItem` refuses to act on an already-ticked task
     * and the XP ledger settles a day's stimuli once, so reverting a tick here
     * would credit points the server has already banked. The gesture instead
     * does the useful thing — opens the agent's result when there is one, tries
     * a failed run again — and says why otherwise.
     */
    onMiniClick() {
      if (this.agentLive) return;
      // Retry and cancel live on the agent's detail sheet (D-13); this is the
      // way through to them from the badge that shows the stall.
      if (this.agentStalled) {
        this.goTo('/agents');
        return;
      }
      if (this.agentFailed) {
        this.retryAgent();
        return;
      }
      if (this.agentFinished) {
        this.openAgentResult();
        return;
      }
      this.$notify({
        title: 'Already ticked',
        text: "A tick is final for the day — today's points are banked against it.",
        group: 'notify',
        type: 'info',
        duration: 3000,
      });
    },
    /**
     * Start Task: complete the routine, do NOT fire the agent.
     *
     * The redeem branch is not an extra: `tickRoutine` refuses a `passed` task,
     * so on a redeemable routine Start Task used to do nothing at all while
     * Start Agent right beside it worked. Both buttons now reach the same two
     * paths, and only `fireAgent` tells them apart.
     */
    onStartTask() {
      this.actionSheetOpen = false;
      const row = this.focusRow;
      if (!row) return;
      if (row.redeemable) {
        this.redeemRoutine(row, { fireAgent: false });
        return;
      }
      this.tickRoutine(row, { fireAgent: false });
    },
    onStartAgent() {
      this.actionSheetOpen = false;
      const row = this.focusRow;
      if (!row) return;
      // Explicit press: failures may report loudly (agentImplicit false).
      if (!row.ticked && !row.passed && !row.wait) {
        this.tickRoutine(row, { agentImplicit: false });
        return;
      }
      if (row.redeemable) {
        this.redeemRoutine(row, { fireAgent: true, agentImplicit: false });
        return;
      }
      // Same refusal as the tick/redeem paths — this one dispatches directly
      // rather than through `fireAgentWhenReady`, so it needs its own guard.
      if (this.refuseAgentWithoutPoints(row.id)) return;
      const goalId = this.findFirstGoalIdForRoutine(row.id);
      if (goalId && !String(goalId).startsWith('temp-')) {
        this.$agent.fireStartEventIfPresent({
          taskRef: row.id, goalId, goalDate: this.date, goalPeriod: 'day',
        });
      }
    },
    /**
     * Build / edit the focused routine's agent.
     *
     * The Agents page's own container, driven imperatively exactly as
     * `SettingsTime.manageAgent` drives it — so Home does not keep a second agent
     * form, a second save path, or a second idea of which routines are free.
     */
    onBuildAgent() {
      this.actionSheetOpen = false;
      const row = this.focusRow;
      if (!row || !this.$refs.agentForm) return;
      const existing = this.$agent && this.$agent.getByTaskRef(String(row.id));
      if (existing) this.$refs.agentForm.openEdit(existing);
      else this.$refs.agentForm.openNew(String(row.id));
    },
    onAgentSaved() {
      this.$agent.fetchAll();
    },

    /**
     * Tick a routine. Ported wholesale from the legacy dashboard's checkClick —
     * the pending-entity guard, the `did` wait and the optimistic response's
     * exact __typenames are each there for a reported bug (see the comments).
     */
    async tickRoutine(task, { fireAgent = true, agentImplicit = true } = {}) {
      if (!task) return;
      if (this.blockedBySkip()) return;
      this.trackTaskEvent('complete', {
        id: task.id, name: task.name, time: task.time, points: task.points, ticked: true,
      });

      if (task.redeemable) {
        this.redeemRoutine(task, { fireAgent, agentImplicit });
        return;
      }
      if (task.passed || task.wait || task.ticked) return;

      const pendingKey = `routine:${task.id}`;
      // Per-item coalescing — the tick is monotonic, so a second tap has
      // nothing to correct.
      if (pendingMutations.has(pendingKey)) return;
      pendingMutations.add(pendingKey);

      // Tapped on the placeholder (the server's day has not arrived yet): the
      // ring goes green now, and the tick is sent once the real day is here and
      // agrees it can be ticked.
      const onPlaceholder = this.showingPlaceholder;
      if (onPlaceholder) this.$set(this.localTicks, task.id, true);
      const dropLocalTick = () => {
        if (this.localTicks[task.id]) this.$delete(this.localTicks, task.id);
      };

      this.measureFly(task);
      const { date } = this;
      const tickedAt = Date.now();
      // Copied before the optimistic write lands: the pill names what the tick
      // credited, which is this against the stimuli the mutation returns.
      let stimuliBefore = (task.stimuli || []).map((st) => ({ name: st.name, earned: st.earned }));

      // Claim the tick locally the instant it is tapped: from here until the
      // server confirms, no query response may write `ticked` on this task —
      // including reads already on the wire.
      guardFields('RoutineItem', task.id, { ticked: true });

      let did = '';
      try {
        did = await this.ensureRoutineId();
      } catch (e) {
        did = '';
      }
      if (!did) {
        releaseEntity('RoutineItem', task.id);
        pendingMutations.remove(pendingKey);
        dropLocalTick();
        this.clearFly();
        this.$notify({
          title: 'Error',
          text: "Couldn't load today's routine. Check your connection and try again.",
          group: 'notify',
          type: 'error',
          duration: 3000,
        });
        return;
      }

      if (onPlaceholder) {
        // The placeholder only guessed this routine's state; the server's day
        // decides. Already ticked (another device): nothing to send. Its
        // window gone: that is a redeem, not a tick.
        const settled = this.settledTask(task.id);
        if (!settled || settled.ticked || settled.passed || settled.wait) {
          releaseEntity('RoutineItem', task.id);
          pendingMutations.remove(pendingKey);
          dropLocalTick();
          this.clearFly();
          if (settled && settled.redeemable) this.redeemWhenSettled(settled, { fireAgent, agentImplicit });
          else if (settled && !settled.ticked) this.notifyRouteRefused(settled);
          return;
        }
        stimuliBefore = (settled.stimuli || []).map((st) => ({ name: st.name, earned: st.earned }));
      }

      await this.$apollo
        .mutate({
          mutation: gql`
            mutation tickRoutineItem($id: ID!, $taskId: String!, $ticked: Boolean!) {
              tickRoutineItem(id: $id, taskId: $taskId, ticked: $ticked) {
                id
                tasklist {
                  id
                  name
                  ticked
                  points
                  startEvent
                  endEvent
                  stimuli { name splitRate earned }
                }
              }
            }
          `,
          variables: { id: did, taskId: task.id, ticked: true },
          // __typename MUST match the cache's real types (RoutineItem /
          // StimuliItem). Writing the wrong one mints phantom entities that
          // Apollo later GCs, reverting a green tick to white.
          optimisticResponse: {
            __typename: 'Mutation',
            tickRoutineItem: {
              __typename: 'Routine',
              id: did,
              tasklist: this.tasklist.map((t) => {
                if (t.id !== task.id) return { ...t, __typename: 'RoutineItem' };
                const stimuli = (t.stimuli || []).map((s) => {
                  if (s.name !== 'D') return { ...s, __typename: 'StimuliItem' };
                  return { ...s, __typename: 'StimuliItem', earned: t.points || s.earned };
                });
                return {
                  ...t, __typename: 'RoutineItem', ticked: true, stimuli,
                };
              }),
            },
          },
          update: (cache, { data: payload }) => {
            const result = payload && payload.tickRoutineItem;
            if (!result) return;
            try {
              cache.writeQuery({
                query: ROUTINE_DATE_QUERY,
                variables: { date: this.date },
                data: { routineDate: result },
              });
            } catch (e) {
              // Never lose the tick: write the flag straight onto the
              // normalized entity rather than re-reading the whole query.
              try {
                cache.writeFragment({
                  id: `RoutineItem:${task.id}`,
                  fragment: gql`fragment TickedFlag on RoutineItem { ticked }`,
                  data: { __typename: 'RoutineItem', ticked: true },
                });
              } catch (e2) {
                updateRoutineTaskInCache(cache, {
                  date: this.date, taskId: task.id, ticked: true,
                });
              }
            }
          },
        })
        .then(({ data: payload }) => {
          this.trackMutationPerformance('tickRoutineItem', {
            id: did, taskId: task.id, ticked: true,
          }, tickedAt);
          eventBus.$emit(EVENTS.ROUTINE_TICKED);
          const result = (payload && payload.tickRoutineItem) || {};
          const saved = (result.tasklist || []).find((t) => t && t.id === task.id);
          this.onRoutineTicked(task, {
            fireAgent,
            agentImplicit,
            credited: earnedDeltas(stimuliBefore, saved && saved.stimuli),
          });
          this.askForInsight(task, date);
        })
        .catch(() => {
          // Apollo rolls the optimistic write back; drop the guard too, or it
          // would keep pinning a tick that was never saved.
          releaseEntity('RoutineItem', task.id);
          this.clearFly();
          this.notifyGeneric();
        })
        .finally(() => {
          pendingMutations.remove(pendingKey);
          // By now the cache holds the tick (or Apollo has rolled it back).
          dropLocalTick();
        });
    },

    /**
     * A routine as the SERVER's day has it, brought up to the clock the way the
     * pass/wait sweep is about to (`withClockFlags`), with `redeemable` worked
     * out by the same rule as the card (utils/routineFocusModel.js). Null while
     * the server's day has not arrived.
     */
    settledTask(taskId) {
      const live = this.liveRoutine;
      const raw = live && (live.tasklist || []).find((t) => t && t.id === taskId);
      if (!raw) return null;
      const task = this.isToday
        ? withClockFlags({ tasklist: [raw] }, this.date, this.now || moment()).tasklist[0]
        : raw;
      return {
        ...task,
        redeemable: !!task.passed && !task.ticked && !task.redeemed && this.isToday,
      };
    },

    /**
     * Resolve once the server's copy of a routine satisfies `test`, or with
     * null after `ms`. A redeem needs the server to have marked the routine
     * passed (the pass/wait sweep runs just after the day arrives); sent any
     * sooner, it is refused.
     */
    untilServerTask(taskId, test, ms = 6000) {
      const deadline = Date.now() + ms;
      return new Promise((resolve) => {
        const check = () => {
          const live = this.liveRoutine;
          const raw = live && (live.tasklist || []).find((t) => t && t.id === taskId);
          if (raw && test(raw)) {
            resolve(raw);
            return;
          }
          if (Date.now() > deadline) {
            resolve(null);
            return;
          }
          setTimeout(check, 150);
        };
        check();
      });
    },

    /** A redeem tapped on the placeholder: wait for the server's day, then decide. */
    async redeemWhenSettled(task, opts) {
      // One wait per routine however often it is tapped. Not pendingMutations:
      // nothing is on the wire yet, and that registry pauses every refresh.
      if (!this.settlingRedeems) this.settlingRedeems = {};
      if (this.settlingRedeems[task.id]) return;
      this.settlingRedeems[task.id] = true;
      try {
        let did = '';
        try {
          did = await this.ensureRoutineId();
        } catch (e) {
          did = '';
        }
        if (!did) {
          this.$notify({
            title: 'Error',
            text: "Couldn't load today's routine. Check your connection and try again.",
            group: 'notify',
            type: 'error',
            duration: 3000,
          });
          return;
        }
        const settled = this.settledTask(task.id);
        if (!settled || settled.ticked) return;
        if (!settled.redeemable) {
          if (!settled.passed && !settled.wait) this.tickRoutine(settled, opts);
          else this.notifyRouteRefused(settled);
          return;
        }
        await this.untilServerTask(task.id, (raw) => raw.passed || raw.ticked);
        const row = this.rows.find((r) => r.id === task.id);
        if (row && row.redeemable) {
          this.redeemRoutine(row, opts);
        } else if (row && !row.ticked) {
          this.$notify({
            title: `${row.name} isn't ready to redeem yet`,
            text: 'Try again in a moment.',
            group: 'notify',
            type: 'info',
            duration: 3000,
          });
        }
      } finally {
        delete this.settlingRedeems[task.id];
      }
    },

    onRoutineTicked(task, { fireAgent, agentImplicit, credited = [] }) {
      const row = this.rows.find((r) => r.id === task.id) || task;
      // What the tick CREDITED, never the routine's label: a G-labelled routine
      // whose tick moves D alone may not claim 'G +N' (D-02). A routine worth no
      // points credits nothing, and then the pill claims nothing.
      const delta = credited.map((c) => `${c.name} +${c.points}`).join(' · ');
      const lead = credited[0];

      this.postChatEvent({
        text: delta ? `Routine ticked · ${delta}` : 'Routine ticked',
        tone: 'green',
        icon: 'check_circle',
        taskRef: task.id,
      });
      this.$notify({
        title: delta ? `${row.name} done · ${delta}` : `${row.name} done`,
        text: lead
          ? `${lead.label} moved to ${Math.round(this.stimulusTotals[lead.name] || 0)}%`
          : 'This routine carries no stimulus points.',
        group: 'notify',
        type: 'success',
        duration: 3000,
      });

      // The thread hears about it from `onAgentEventSettled`, once the start
      // event was answered.
      if (fireAgent) this.fireAgentWhenReady(task.id, { implicit: agentImplicit });
    },

    /** Spend points to rescue a passed routine. Ported from redeemClick. */
    redeemRoutine(task, { fireAgent = true, agentImplicit = true } = {}) {
      this.actionSheetOpen = false;
      // Placeholder: there is no document id to redeem against yet.
      if (this.showingPlaceholder || !this.did) {
        this.redeemWhenSettled(task, { fireAgent, agentImplicit });
        return;
      }
      const cost = this.getRedeemCost(task);
      const balance = this.xpBalance;
      const entitled = !!(balance && balance.entitled);

      this.trackButtonClick('task_redeem_button', {
        task_id: task.id, task_name: task.name, cost, available: (balance && balance.available) || 0,
      });

      // Local affordability check — the server re-validates authoritatively.
      // Same rule the ring's pre-flight runs, so the two cannot disagree.
      if (!this.canAffordRedeem(task)) {
        this.paywallCost = cost;
        this.paywallDrawerOpen = true;
        return;
      }

      const pendingKey = `redeem:${task.id}`;
      if (pendingMutations.has(pendingKey)) return;
      pendingMutations.add(pendingKey);

      const redeemedAt = Date.now();
      const { date } = this;
      this.measureFly(task);
      // Optimistic response only when both routine and balance are cached —
      // the shape must match the mutation's selection set field-for-field.
      const canOptimize = !!(this.routineDate && balance);
      const optimisticResponse = canOptimize ? {
        __typename: 'Mutation',
        redeemRoutineItem: {
          __typename: 'RedeemResult',
          routine: {
            ...this.routineDate,
            tasklist: this.tasklist.map((t) => {
              if (t.id !== task.id) return { ...t };
              const stimuli = (t.stimuli || []).map((s) => (s.name !== 'D'
                ? { ...s }
                : { ...s, earned: t.points || s.earned }));
              return {
                ...t, ticked: true, redeemed: true, stimuli,
              };
            }),
          },
          balance: {
            ...balance,
            used: balance.used + (entitled ? 0 : cost),
            available: balance.available - (entitled ? 0 : cost),
          },
        },
      } : undefined;

      this.$apollo
        .mutate({
          mutation: REDEEM_ROUTINE_ITEM_MUTATION,
          variables: { id: this.did, taskId: task.id, date: this.date },
          optimisticResponse,
          update: (cache, { data: payload }) => {
            const result = payload && payload.redeemRoutineItem;
            if (!result) return;
            if (result.routine) {
              try {
                cache.writeQuery({
                  query: ROUTINE_DATE_QUERY,
                  variables: { date: this.date },
                  data: { routineDate: result.routine },
                });
              } catch (e) {
                // Never lose the redeemed tick.
                try {
                  cache.writeFragment({
                    id: `RoutineItem:${task.id}`,
                    fragment: gql`fragment RedeemedFlags on RoutineItem { ticked redeemed }`,
                    data: { __typename: 'RoutineItem', ticked: true, redeemed: true },
                  });
                } catch (e2) {
                  updateRoutineTaskInCache(cache, {
                    date: this.date, taskId: task.id, ticked: true,
                  });
                }
              }
            }
            if (result.balance) {
              cache.writeQuery({ query: XP_BALANCE_QUERY, data: { xpBalance: result.balance } });
            }
          },
        })
        .then(({ data: payload }) => {
          this.trackMutationPerformance('redeemRoutineItem', {
            id: this.did, taskId: task.id,
          }, redeemedAt);
          eventBus.$emit(EVENTS.ROUTINE_TICKED);
          eventBus.$emit(EVENTS.XP_REDEEMED);

          this.postChatEvent({
            text: `Redeemed with ${cost} points · ticked`,
            tone: 'blue',
            icon: 'diamond',
            taskRef: task.id,
          });
          this.askForInsight(task, date);

          if (fireAgent) this.fireAgentWhenReady(task.id, { implicit: agentImplicit });

          const newBalance = payload
            && payload.redeemRoutineItem
            && payload.redeemRoutineItem.balance;
          const receipt = describeRedeemReceipt(cost, newBalance, {
            startingAgent: fireAgent && !agentImplicit,
          });
          if (receipt) {
            this.$notify({
              title: receipt.title,
              text: receipt.text,
              group: 'notify',
              type: 'info',
              duration: 5000,
            });
          }
        })
        .catch((error) => {
          this.clearFly();
          const message = (error && error.message) || '';
          if (message.includes('402')) {
            this.paywallCost = cost;
            this.paywallDrawerOpen = true;
            return;
          }
          const { title, text } = describeRedeemFailure(message, {
            startingAgent: fireAgent && !agentImplicit,
          });
          this.$notify({
            title, text, group: 'notify', type: 'error', duration: 4000,
          });
        })
        .finally(() => {
          pendingMutations.remove(pendingKey);
        });
    },

    /**
     * Resolve `did` (the routine document id), waiting for it when the query is
     * still in flight. A mid-session midnight rollover briefly leaves it
     * holding YESTERDAY's id, and ticking with the wrong one lands on the wrong
     * day's document — the "new day: tick goes green but is not saved" report.
     */
    async ensureRoutineId() {
      if (this.did) return this.did;
      if (this.routineDate && this.routineDate.id) {
        this.did = this.routineDate.id;
        return this.did;
      }
      await this.addNewDayRoutine();
      if (this.did) return this.did;
      return new Promise((resolve) => {
        const deadline = Date.now() + 8000;
        const poll = () => {
          if (this.did) { resolve(this.did); return; }
          if (this.routineDate && this.routineDate.id) {
            this.did = this.routineDate.id;
            resolve(this.did);
            return;
          }
          if (Date.now() > deadline) { resolve(''); return; }
          setTimeout(poll, 150);
        };
        poll();
      });
    },

    /**
     * Create the viewed day's routine document.
     *
     * Goes through `$routine.addRoutine` (the same path the legacy dashboard
     * uses) rather than an inline mutation: TWO routine-creation paths racing on
     * a new day is what produced duplicate documents, where a tick written to
     * one silently vanished. The per-date in-flight guard is the second half of
     * that fix — one create per date, however many callers ask.
     */
    addNewDayRoutine() {
      const { date } = this;
      if (!this.pendingRoutineCreates) this.pendingRoutineCreates = {};
      if (this.pendingRoutineCreates[date]) return this.pendingRoutineCreates[date];

      this.preparingRoutine = true;
      const inFlight = this.$routine
        .addRoutine(date)
        // Refetch through THIS page's routine query, which selects the full task
        // shape (stimuli, redeemed, passedPoints). The store's lighter query
        // omits stimuli, and because routine tasks reuse the same _id across
        // days Apollo normalises them to one entity per task — so yesterday's
        // stimulus values would linger on the new day.
        .then(() => {
          const query = this.$apollo.queries.routineDate;
          return query && typeof query.refetch === 'function' ? query.refetch() : null;
        })
        .catch((error) => {
          console.error('[RoutineFocus] addRoutine failed:', error);
        })
        .finally(() => {
          this.preparingRoutine = false;
          // Release the guard so a genuine later need can create it again.
          delete this.pendingRoutineCreates[date];
        });

      this.pendingRoutineCreates[date] = inFlight;
      return inFlight;
    },

    // =====================================================================
    // Agents
    // =====================================================================
    effectiveAgentStatus(taskRef) {
      // Badges are only about TODAY's trigger: another day's view shows every
      // agent idle (routine tasks share their _id across days, so a taskRef-keyed
      // badge would otherwise paint today's run onto yesterday's card), and a
      // badge set on a previous day never survives into a new one.
      if (!taskRef || !this.isToday) return '';
      const day = this.$agent.statusDay;
      const status = (day && day !== this.todayDate)
        ? '' : (this.$agent.statusByRoutineId[taskRef] || '');
      // The saved transcript (today's goal item `reward`) is the authority on
      // "finished". The badge map is day-scoped localStorage, so a fresh
      // session reads '' and would lose View result although the server kept
      // it (D-16); a late start dispatch can also leave it on 'listening'.
      // Not when the server knows today's run: then 'listening' is a new run,
      // and the transcript is the one before it.
      const { knowsRun } = this.$agent;
      const known = typeof knowsRun === 'function' && knowsRun(taskRef);
      const unsure = status === '' || (status === 'listening' && !known);
      if (unsure && this.taskAgentEndEventDone(taskRef)) return 'finished';
      return status;
    },
    /** Today's saved transcript for a routine, if its agent has finished. */
    taskAgentReward(taskRef) {
      const item = this.dayGoalItems.find((gi) => gi.taskRef === taskRef && gi.reward);
      return item ? item.reward : '';
    },
    taskAgentEndEventDone(taskRef) {
      if (!taskRef) return false;
      return this.dayGoalItems.some((item) => item.taskRef === taskRef && item.reward);
    },
    /**
     * Whether the run on a routine has stalled — its end event was due and
     * never completed (D-13). The verdict is the store's: it holds the due
     * stamp and knows what is on the wire. `now` is read so the page's minute
     * ticker re-evaluates it as the bound passes.
     */
    runStalled(taskRef) {
      if (!taskRef || typeof this.$agent.isStalled !== 'function') return false;
      return this.$agent.isStalled(taskRef, this.now && this.now.valueOf());
    },
    /** See utils/agentPointsGuard — the rule is shared with the Start sheet. */
    refuseAgentWithoutPoints(taskRef) {
      return refuseAgentWithoutPoints(this.$notify, this.tasklist.find((t) => t.id === taskRef));
    },
    fireAgentWhenReady(taskRef, { implicit = true } = {}) {
      if (this.refuseAgentWithoutPoints(taskRef)) return null;
      return startAgentWhenReady({
        taskRef,
        implicit,
        agent: this.$agent.getByTaskRef(taskRef),
        readGoalId: () => this.findFirstGoalIdForRoutine(taskRef),
        isSettled: () => pendingMutations.empty(),
        setStatus: (ref, status) => this.$agent.setLocalStatus(ref, status),
        clearStatus: (ref) => this.$agent.clearLocalStatus(ref),
        fire: ({ goalId }) => this.$agent.fireStartEventIfPresent({
          taskRef, goalId, goalDate: this.date, goalPeriod: 'day', implicit,
        }).catch(() => null),
        notify: ({ title, text }) => this.$notify({
          title, text, group: 'notify', type: 'warning', duration: 4000,
        }),
      });
    },
    /**
     * End-event rule: a listening agent completes when the routine task's
     * SLOT counter is full — a stimulus-derived total, not the checklist
     * length (D-20). The checklist is what the user sees; the slots are what
     * the economy counts.
     */
    maybeFireAgentEndEvent(taskRef, goalId) {
      const task = this.tasklist.find((t) => t.id === taskRef);
      if (!task) return;
      const total = this.countTaskTotal(task);
      const completed = this.countTaskCompleted(task);
      if (total <= 0 || completed < total) return;
      // The counter is full, so the end event is OWED from here on however this
      // call ends. That stamp is what bounds the stall (D-13) — without it a
      // run that never closed looked identical to one still listening.
      if (typeof this.$agent.markEndEventDue === 'function') this.$agent.markEndEventDue(taskRef);

      // Say nothing unless something is actually going out. `fireEndEvent`
      // refuses three ways — no end event configured, no run open, or a run
      // opened on an earlier day — and returned `null` for all of them, which
      // this swallowed: the thread announced "end event firing", the bolt stage
      // was switched on, and neither was true. The animation never appeared
      // either, because the flag was cleared in the same microtask the refusal
      // resolved in, so it flipped on and off before a single paint.
      //
      // "No run open" is only this device's view, though. The agent was loaded
      // when the page mounted, so a run started since on another device (iPad
      // starts it, the phone completes it) is invisible here. Ask the server
      // before concluding there is nothing to close.
      //
      // And when the server has no run either, but THIS device's badge says it
      // started one today, the start's record was lost (the app closed while
      // the webhook was still answering): the badge is the evidence, so the
      // run is re-opened and closed.
      if (!this.$agent.canFireEndEvent(taskRef)) {
        if (typeof this.$agent.fetchByTaskRef !== 'function') return;
        this.$agent.fetchByTaskRef(taskRef)
          .then(() => (this.$agent.canFireEndEvent(taskRef)
            || (this.$agent.adoptLocalRun && this.$agent.adoptLocalRun(taskRef))))
          .then(() => {
            if (this.$agent.canFireEndEvent(taskRef)) this.dispatchAgentEndEvent(taskRef, goalId);
          })
          .catch(() => {});
        return;
      }
      this.dispatchAgentEndEvent(taskRef, goalId);
    },
    /**
     * A routine finished while its end event could not go out (or the app
     * closed first) is still "listening" with a full counter. Re-run the end
     * rule for those on open and on pull to refresh, so it does not stay stuck.
     */
    fireDueEndEvents() {
      if (!this.isToday) return;
      this.tasklist.forEach((task) => {
        if (this.effectiveAgentStatus(task.id) === 'listening') this.maybeFireAgentEndEvent(task.id);
      });
    },
    dispatchAgentEndEvent(taskRef, goalId) {
      // Already going out for this routine: a second "end event firing" pill
      // (and a second webhook) is a duplicate, not a retry.
      if (this.endEventFiring[taskRef]) return;
      const gid = goalId || this.findFirstGoalIdForRoutine(taskRef);
      this.$set(this.endEventFiring, taskRef, true);
      this.postChatEvent({
        text: 'All tasks complete — end event firing',
        tone: 'blue',
        icon: 'bolt',
        taskRef,
      });
      this.$agent
        .fireEndEvent({ taskRef, goalId: gid })
        .catch(() => {})
        .then(() => {
          this.$delete(this.endEventFiring, taskRef);
        });
    },
    /**
     * The chat's `run_agent` turn: the user did not like the result, or changed
     * the checklist it was made from, and asked for the agent again.
     *
     * The server only answers `run_agent` for a stage that can take a run, but
     * the model's round trip takes long enough for that to change, so the same
     * refusals are read again here, against the routine and day the message
     * was sent on.
     *
     * A stalled run gets its end event back on the wire, the stall's own retry.
     * Anything else opens a new run with the start event, as Start Agent does,
     * and when the checklist is already done the end event follows straight
     * away: that is what makes the new result, which replaces the saved one.
     */
    runAgentFromChat({ taskRef, date } = {}) {
      if (!taskRef || date !== this.date || !this.isToday) return null;
      const agent = this.$agent.getByTaskRef(taskRef);
      if (!agent || !agent.startEvent || !agent.startEvent.value) return null;
      if (this.refuseAgentWithoutPoints(taskRef)) return null;
      const status = this.effectiveAgentStatus(taskRef);
      if (this.endEventFiring[taskRef] || ['waiting', 'running', 'firing'].includes(status)) return null;
      if (status === 'stalled' || (status === 'listening' && this.runStalled(taskRef))) {
        this.maybeFireAgentEndEvent(taskRef);
        return null;
      }
      return Promise.resolve(this.fireAgentWhenReady(taskRef, { implicit: false }))
        .then((outcome) => {
          if (outcome === 'failed') return;
          // Only a start that opened a run has an end event to send.
          if (this.$agent.canFireEndEvent(taskRef)) this.maybeFireAgentEndEvent(taskRef);
        });
    },
    /**
     * "Try again" on a failed run, from the card's line or the badge: the same
     * new run the chat's "Run the agent again" opens.
     */
    retryAgent() {
      const row = this.focusRow;
      if (!row) return;
      this.runAgentFromChat({ taskRef: row.id, date: this.date });
    },

    // =====================================================================
    // Stimulus arithmetic (the D/K/G rings and the slot counters)
    // =====================================================================
    /**
     * Day total for one stimulus. G is scaled by how far into the week/month/
     * year the day sits — the same multipliers the legacy dashboard used, and
     * the ones the XP ledger caps at 100 after scaling.
     */
    countTotal(stimulus = 'D') {
      const earned = this.tasklist.reduce((total, task) => {
        const current = (task.stimuli || []).find((st) => st.name === stimulus);
        return current && current.earned ? total + current.earned : total;
      }, 0);
      if (stimulus !== 'G') return earned;

      const day = moment(this.date, 'DD-MM-YYYY');
      if (day.weekday() < threshold.weekDays - 1) return earned * 4;
      if (this.weekOfMonth(day) < threshold.monthWeeks - 1) return earned * 2;
      if (day.month() < threshold.yearMonths - 1) return Number((earned * 1.334).toFixed(1));
      return earned;
    },
    weekOfMonth(day) {
      const addFirstWeek = day.clone().startOf('month').weekday() < 2 ? 1 : 0;
      return day.week() - day.clone().startOf('month').week() + addFirstWeek;
    },
    countTaskTotal(task) {
      const d = (task.stimuli || []).find((st) => st.name === 'D');
      const k = (task.stimuli || []).find((st) => st.name === 'K');
      if (!d || !k || !k.splitRate) return 0;
      return Number((d.splitRate / k.splitRate).toFixed(0));
    },
    /**
     * How many of the routine's slots are filled. The TOTAL stays the
     * points-derived slot count from the routine's time gap (countTaskTotal,
     * D-20); only this side is a count, taken from the routine's own completed
     * day goal items.
     *
     * It used to invert the K ledger — total * (K.earned / task.points) — which
     * agrees with the count for every points > 0 routine but short-circuits to
     * 0 on a 0-point one: the server adds points/slots to K.earned per
     * completion (utils/stimulusPoints.js), so a routine worth 0 never moves
     * K.earned and the ratio stayed 0 however many items were done. A
     * listening agent there never reached its total and sat in 'listening'
     * forever (D-03). points = 0 is legitimate data, not a bad input.
     */
    countTaskCompleted(task) {
      if (!task || !task.id) return 0;
      if (!this.countTaskTotal(task)) return 0;
      return this.dayGoalItems
        .filter((item) => item && item.taskRef === task.id && item.isComplete).length;
    },
    getRedeemCost(task) {
      if (!task) return 0;
      return typeof task.passedPoints === 'number' ? task.passedPoints : (task.points || 0);
    },
    /**
     * Whether the balance covers rescuing this routine.
     *
     * One rule, read twice: the ring's pre-flight and `redeemRoutine`'s own
     * check. The server re-validates authoritatively either way.
     */
    canAffordRedeem(task) {
      const balance = this.xpBalance;
      if (!balance) return true;
      if (balance.entitled) return true;
      return balance.available >= this.getRedeemCost(task);
    },
    /** What pressing Start on this routine will actually cost. */
    redeemCostForTask(task) {
      if (!task || !task.redeemable) return 0;
      if (this.xpBalance && this.xpBalance.entitled) return 0;
      return this.getRedeemCost(task);
    },

    // =====================================================================
    // Tick flight (phone only)
    // =====================================================================
    /**
     * Measure the ring's current rect and the header target, so the ghost can
     * be animated between them. Returns null on tablet/desktop (which shrink
     * the ring in place instead) or when either element is missing.
     */
    measureFly(task) {
      if (this.shell !== 'phone') return null;
      if (!task || task.id !== this.resolvedFocusId) return null;
      const { card, topbar } = this.$refs;
      if (!card || !topbar) return null;

      const ring = card.ringRect();
      const target = topbar.ringTargetRect();
      if (!ring || !ring.width || !target || !target.width) return null;

      // The ghost is positioned against this page's own box.
      const base = this.$el.getBoundingClientRect();
      const inset = 10; // the tick button's inset inside the 120px ring
      const size = ring.width - inset * 2;
      const left = ring.left - base.left + inset;
      const top = ring.top - base.top + inset;
      const targetCx = target.left - base.left + target.width / 2;
      const targetCy = target.top - base.top + target.height / 2;

      const flight = {
        id: Date.now(),
        left,
        top,
        size,
        dx: targetCx - (left + size / 2),
        dy: targetCy - (top + size / 2),
        scale: target.width / size,
        name: '',
        tLeft: 0,
        tTop: 0,
        tDx: 0,
        tDy: 0,
      };

      const titleRect = card.titleRect();
      const nameRect = topbar.nameTargetRect();
      if (titleRect && nameRect) {
        flight.name = task.name;
        flight.tLeft = titleRect.left - base.left;
        flight.tTop = titleRect.top - base.top;
        flight.tDx = (nameRect.left - base.left) - flight.tLeft;
        flight.tDy = (nameRect.top - base.top) - flight.tTop;
      }

      this.fly = flight;
      if (this.flyTimer) clearTimeout(this.flyTimer);
      this.flyTimer = setTimeout(() => {
        if (this.fly && this.fly.id === flight.id) this.fly = null;
        this.flyTimer = null;
      }, FLY_MS);
      return flight;
    },
    clearFly() {
      if (this.flyTimer) clearTimeout(this.flyTimer);
      this.flyTimer = null;
      this.fly = null;
    },

    // =====================================================================
    // Deep links (/home/:routineId/:action from a push notification)
    // =====================================================================
    maybeDispatchRouteAction() {
      const { routineId, action } = this.$route.params || {};
      if (!routineId || !action) return;
      if (!this.rows.length) return;

      // The placeholder is a guess: only the server's day may act on a deep
      // link, or say a routine is not on today's list. The `rows` watcher runs
      // this again when that day arrives. Bringing the routine into view needs
      // no wait.
      if (this.showingPlaceholder) {
        if (this.rows.some((r) => r.id === routineId)) this.focusRoutineId = routineId;
        return;
      }

      const dispatchKey = `${routineId}:${action}`;
      if (this.dispatchedRouteAction === dispatchKey) return;

      const row = this.rows.find((r) => r.id === routineId);
      if (!row) {
        this.dispatchedRouteAction = dispatchKey;
        this.$notify({
          title: 'Routine not found',
          text: "That routine isn't on today's list.",
          group: 'notify',
          type: 'warning',
          duration: 3000,
        });
        this.$router.replace('/home').catch(() => {});
        return;
      }

      // Complete and Start decide from `ticked`/`passed`/`wait`, and on a cold
      // open those are still being written: the first rows of a new day carry
      // the template's `wait`, and a routine past its window is not `passed`
      // until the sweep's response lands. Deciding on the first rows ticked
      // nothing (tickRoutine refuses `wait`) or ticked a missed routine for free.
      if ((action === 'complete' || action === 'start') && !this.routeRowSettled(row, action)) {
        this.awaitRouteSettle(dispatchKey, row);
        return;
      }
      this.dispatchedRouteAction = dispatchKey;
      if (this.routeSettleTimer) clearTimeout(this.routeSettleTimer);
      this.routeSettleTimer = null;

      this.focusRoutineId = row.id;
      if (action === 'complete') {
        this.completeFromRoute(row);
        return;
      }
      // "Do now" and body taps open the routine; an insight nudge also brings
      // its chat thread into view.
      if (action === 'focus') return;
      if (action === 'insight') {
        this.$nextTick(() => {
          const chat = this.$refs.chat && this.$refs.chat.$el;
          if (chat && chat.scrollIntoView) chat.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        return;
      }
      // A push is about this routine: its cue may fire a little before the
      // routine's window opens (learned timing), so it is allowed to start or
      // build even when another routine is still current.
      const fromPush = this.$route.query && this.$route.query.src === 'push';
      if (!row.isCurrent && !fromPush) {
        this.$notify({
          title: 'Not your current task',
          text: 'Start/Build are only available for the active routine.',
          group: 'notify',
          type: 'info',
          duration: 3000,
        });
        return;
      }
      if (action === 'start') this.startFromRoute(row);
      if (action === 'build') this.onBuildAgent();
    },
    /**
     * Whether pass/wait maintenance has caught up with a routine — the same
     * clock rule `routinePassWaitMixin` writes from: `passed` once it is
     * TIMES_UP_TIME past, `wait` cleared PROACTIVE_START_TIME before. Both flags
     * only ever move toward the clock, so a row that already agrees is settled.
     * Start also reads the day's goal items, so it waits for those to load.
     */
    routeRowSettled(row, action) {
      if (!row) return false;
      if (action === 'start' && this.goalsFirstLoad) return false;
      if (row.ticked) return true;
      if (!this.canMaintainPassWait) return false;
      const minutes = moment.duration(moment(row.time, 'HH:mm').diff(moment())).asMinutes();
      if (minutes < -TIMES_UP_TIME && !row.passed) return false;
      if (minutes < PROACTIVE_START_TIME && row.wait) return false;
      return true;
    },
    /**
     * Hold a deep link until its routine settles. The rows watcher re-runs the
     * dispatch as the sweep's responses land; if they never do (a failed
     * mutation, a document that never loads) the link is consumed with a toast
     * instead of acting on the unsettled flags.
     */
    awaitRouteSettle(dispatchKey, row) {
      if (this.routeSettleExpired === dispatchKey) {
        this.dispatchedRouteAction = dispatchKey;
        this.$notify({
          title: `Couldn't open ${row.name}`,
          text: "Today's routine is still updating. Tap the ring to try again.",
          group: 'notify',
          type: 'warning',
          duration: 4000,
        });
        return;
      }
      if (this.routeSettleKey === dispatchKey) return;
      this.routeSettleKey = dispatchKey;
      this.focusRoutineId = row.id;
      if (this.routeSettleTimer) clearTimeout(this.routeSettleTimer);
      this.routeSettleTimer = setTimeout(() => {
        this.routeSettleTimer = null;
        this.routeSettleExpired = dispatchKey;
        this.maybeDispatchRouteAction();
      }, ROUTE_SETTLE_MS);
    },
    /**
     * Push "Complete" is the sheet's Start Task, reached the way the ring
     * reaches it: an open routine ticks (no agent), a passed one goes through
     * the late check-in sheet and its price, and one that cannot be ticked says
     * why.
     */
    completeFromRoute(row) {
      if (row.ticked) return;
      if (row.redeemable) {
        this.onRingAction();
        return;
      }
      if (row.buttonDisabled) {
        this.notifyRouteRefused(row);
        return;
      }
      this.tickRoutine(row, { fireAgent: false });
    },
    /**
     * Push "Start agent" is the sheet's Start Agent. An agent has nothing to run
     * against without an open goal item, and the sheet is where one is typed, so
     * without one — or on a passed routine, whose late check-in is confirmed
     * there — it opens the sheet and ticks nothing.
     */
    startFromRoute(row) {
      if (!row.ticked) {
        if (row.buttonDisabled) {
          this.notifyRouteRefused(row);
          return;
        }
        const hasOpenItem = (row.items || []).some((item) => item && !item.isComplete);
        if (row.redeemable || !hasOpenItem) {
          this.onRingAction();
          return;
        }
      }
      this.onStartAgent();
    },
    notifyRouteRefused(row) {
      this.$notify({
        title: row.wait ? `${row.name} isn't open yet` : `${row.name} can't be ticked now`,
        text: row.wait
          ? `It opens ${PROACTIVE_START_TIME} minutes before ${row.time}.`
          : 'Its window has closed.',
        group: 'notify',
        type: 'info',
        duration: 3000,
      });
    },

    // =====================================================================
    // Day rollover
    // =====================================================================
    async handleDayChange(newDate) {
      this.todayDate = newDate;
      this.date = newDate;
      this.focusRoutineId = '';
      this.period = 'day';
      // Yesterday's agent badges must not carry into the new day.
      this.$agent.clearDayStatuses();
      try {
        const result = await runNewDayReset(newDate);
        if (result && result.errors && result.errors.length) {
          console.warn('[RoutineFocus] new day reset had partial failures:', result.errors);
        }
      } catch (e) {
        console.warn('[RoutineFocus] new day reset failed:', e);
      }
      // The cache is empty and `did` referred to yesterday's document.
      this.did = '';
      this.routineFirstLoad = true;
      this.goalsFirstLoad = true;
      this.addNewDayRoutine();
    },
    handleRoutineItemCheck() {
      if (this.canMaintainPassWait) this.setPassedWait();
      // An agent that is live today writes its contribution on its own clock,
      // not on any event this page hears — keep the list fresh while one runs.
      if (this.anyAgentLiveToday) this.refetchGoals();
    },
    /**
     * Re-read the day's goal items whenever an agent badge changes, so the
     * checklist shows what the agent wrote (READY, transcript) without a pull to
     * refresh. A status that only says an event went out is skipped: nothing has
     * been written yet.
     */
    onAgentStatusChanged(payload) {
      const status = payload && payload.status;
      if (!this.isToday || ['waiting', 'running', 'firing'].includes(status)) return;
      this.refetchGoals();
    },

    /**
     * The thread's lasting line about a run, written once its event was
     * answered: a pill posted when the event went out stayed on screen however
     * the start ended. Runs only ever belong to today, whichever day is shown
     * by the time a slow webhook answers. A failed run nobody asked for stays
     * silent, as the store keeps it.
     */
    onAgentEventSettled({
      taskRef, name, phase, ok, implicit, again,
    }) {
      if (ok && phase === 'start') {
        this.postChatEvent({
          text: again ? 'Agent started again' : 'Agent started',
          tone: 'blue',
          icon: 'smart_toy',
          taskRef,
          date: this.todayDate,
        });
      } else if (!ok && !implicit) {
        this.postChatEvent({
          text: `${name} did not ${phase === 'start' ? 'start' : 'finish'}`,
          tone: 'orange',
          icon: 'error_outline',
          taskRef,
          date: this.todayDate,
        });
      }
    },

    notifyGeneric() {
      this.$notify({
        title: 'Error',
        text: 'An unexpected error occured',
        group: 'notify',
        type: 'error',
        duration: 3000,
      });
    },
  },
};
</script>

<style src="@routine-notes/ui/styles/app/pages/RoutineFocus.css"></style>
