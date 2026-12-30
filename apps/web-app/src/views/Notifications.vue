<template>
  <app-shell-container
    active=""
    title="Notifications"
    @navigate="onNavigate"
    @sign-out="onSignOut"
  >
    <div class="rn-notifications" data-testid="notifications-page">
      <p class="rn-notifications__intro">
        Each routine's own reminder (notify, alarm or off) is set in Routine Settings.
        These are the day-level notifications.
      </p>

      <div
        v-if="deviceNotice"
        class="rn-notifications__device"
        :class="{ 'rn-notifications__device--off': !deviceNotice.ok }"
        role="status"
        :data-testid="`notifications-device-${device.state}`"
      >
        <i class="rn-mi rn-notifications__device-icon">{{ deviceNotice.icon }}</i>
        <div class="rn-notifications__text">
          <div class="rn-notifications__name">{{ deviceNotice.title }}</div>
          <div v-if="deviceNotice.text" class="rn-notifications__desc">{{ deviceNotice.text }}</div>
          <div v-if="device.reason" class="rn-notifications__desc" data-testid="notifications-device-reason">
            {{ device.reason }}
          </div>
          <button
            v-if="deviceNotice.action"
            type="button"
            class="rn-notifications__device-action"
            data-testid="notifications-device-action"
            @click="fixDevice(deviceNotice.action)"
          >{{ deviceNotice.button }}</button>
        </div>
      </div>

      <div v-if="loadError" class="rn-notifications__error" data-testid="notifications-error">
        {{ loadError }}
      </div>

      <ul class="rn-notifications__list">
        <li v-for="row in rows" :key="row.key" class="rn-notifications__row">
          <div class="rn-notifications__text">
            <div class="rn-notifications__name">{{ row.title }}</div>
            <div class="rn-notifications__desc">{{ row.desc }}</div>
            <label v-if="row.timeKey && prefs[row.key]" class="rn-notifications__time">
              <span>at</span>
              <input
                type="time"
                :value="prefs[row.timeKey]"
                :data-testid="`notif-${row.timeKey}`"
                @change="setPref(row.timeKey, $event.target.value)"
              >
            </label>
          </div>
          <button
            type="button"
            role="switch"
            class="rn-notifications__switch"
            :class="{ 'rn-notifications__switch--on': prefs[row.key] }"
            :aria-checked="prefs[row.key] ? 'true' : 'false'"
            :aria-label="row.title"
            :data-testid="`notif-${row.key}`"
            @click="setPref(row.key, !prefs[row.key])"
          >
            <span class="rn-notifications__knob" />
          </button>
        </li>
      </ul>
    </div>
  </app-shell-container>
</template>

<script>
/**
 * /settings/notifications — the day-level notifications sent by
 * apps/cron/src/lifecycle-notifications.js and the missed-days email, each on/off, plus the person's own
 * morning and evening times. Every change saves at once.
 *
 * In the app it also says whether this device can receive any of them: the
 * switches are the account's, and all on means nothing on a phone that never
 * allowed notifications (services/pushStatus.js).
 */
import gql from 'graphql-tag';
import { Capacitor } from '@capacitor/core';
import AppShellContainer from '../containers/AppShellContainer.vue';
import { canOpenSettings, openSettings, pushStatus } from '../services/pushStatus';
import { signOut } from '../utils/signOut';

const LOGOUT_KEY = 'logout';

const PREF_FIELDS = 'morning plan evening streak reengage insights missedEmail morningTime eveningTime';

export const NOTIFICATION_PREFS_QUERY = gql`
  query notificationPrefs {
    notificationPrefs { ${PREF_FIELDS} }
  }
`;

export const UPDATE_NOTIFICATION_PREFS = gql`
  mutation updateNotificationPrefs($prefs: NotificationPrefsInput!) {
    updateNotificationPrefs(prefs: $prefs) { ${PREF_FIELDS} }
  }
`;

export const PREF_ROWS = [
  {
    key: 'morning', timeKey: 'morningTime', title: 'Good morning', desc: 'Your day at a glance: routines, what is first, the run at stake.',
  },
  { key: 'plan', title: 'Day planning', desc: 'Suggested tasks from your week when nothing is planned yet.' },
  {
    key: 'evening', timeKey: 'eveningTime', title: 'End of day progress', desc: 'How the day went, and what is still possible.',
  },
  { key: 'streak', title: 'Streak celebrations', desc: 'When a routine reaches 3, 7, 14, 21, 30… days in a row.' },
  { key: 'insights', title: 'Insights for you', desc: 'When your routines have insights you have not opened yet.' },
  { key: 'reengage', title: 'Welcome back', desc: 'A gentle nudge after a couple of days away — three at most.' },
  { key: 'missedEmail', title: 'Missed days email', desc: 'One email if you miss your routines three days in a row.' },
];

const DEFAULTS = {
  morning: true,
  plan: true,
  evening: true,
  streak: true,
  reengage: true,
  insights: true,
  missedEmail: true,
  morningTime: '07:00',
  eveningTime: '21:00',
};

export default {
  name: 'notifications',

  components: { AppShellContainer },

  data() {
    return {
      prefs: { ...DEFAULTS },
      loadError: '',
      device: pushStatus,
    };
  },

  computed: {
    rows: () => PREF_ROWS,
    /** What to say about this device; nothing in a browser or while unknown. */
    deviceNotice() {
      if (!Capacitor.isNativePlatform()) return null;
      const { state, canAsk } = this.device;
      if (state === 'ready') {
        return { ok: true, icon: 'check_circle', title: 'This device gets your notifications.' };
      }
      if (state === 'off') {
        const notice = {
          icon: 'notifications_off',
          title: 'Notifications are off on this device',
          text: 'Nothing below will reach you here until you allow them.',
        };
        if (canAsk) return { ...notice, action: 'ask', button: 'Allow notifications' };
        if (canOpenSettings()) return { ...notice, action: 'settings', button: 'Open Settings' };
        return { ...notice, text: `${notice.text} In your phone's Settings, open Apps, routine-notes, Notifications.` };
      }
      if (state === 'failed') {
        return {
          icon: 'error_outline',
          title: 'This device could not be set up for notifications',
          text: 'Check your connection and try again.',
          action: 'retry',
          button: 'Try again',
        };
      }
      if (state === 'unsaved') {
        return {
          icon: 'error_outline',
          title: 'This device is not linked to your account yet',
          text: 'Nothing below will reach you here. Check your connection and try again.',
          action: 'retry',
          button: 'Try again',
        };
      }
      return null;
    },
  },

  mounted() {
    // Coming back from the phone's settings is what usually changes the answer.
    document.addEventListener('visibilitychange', this.checkDevice);
    this.checkDevice();
  },
  beforeDestroy() {
    document.removeEventListener('visibilitychange', this.checkDevice);
  },

  async created() {
    try {
      const { data } = await this.$apollo.query({ query: NOTIFICATION_PREFS_QUERY, fetchPolicy: 'network-only' });
      if (data && data.notificationPrefs) this.prefs = { ...DEFAULTS, ...data.notificationPrefs };
    } catch (error) {
      this.loadError = 'Could not load your notification settings.';
    }
  },

  methods: {
    /** Loaded here: the push plugin only exists in the app. */
    async pushService() {
      return (await import('../services/pushService')).default;
    },
    async checkDevice() {
      if (!Capacitor.isNativePlatform() || document.visibilityState === 'hidden') return;
      (await this.pushService()).check();
    },
    async fixDevice(action) {
      if (action === 'settings') openSettings();
      else if (action === 'ask') (await this.pushService()).init();
      else await this.checkDevice();
    },
    async setPref(key, value) {
      const before = this.prefs[key];
      this.prefs = { ...this.prefs, [key]: value };
      try {
        const { data } = await this.$apollo.mutate({
          mutation: UPDATE_NOTIFICATION_PREFS,
          variables: { prefs: { [key]: value } },
        });
        if (data && data.updateNotificationPrefs) {
          this.prefs = { ...DEFAULTS, ...data.updateNotificationPrefs };
        }
      } catch (error) {
        this.prefs = { ...this.prefs, [key]: before };
        this.$notify({
          title: 'Not saved',
          text: 'Could not save that setting. Try again.',
          group: 'notify',
          type: 'error',
          duration: 3000,
        });
      }
    },
    onNavigate(key, item) {
      if (key === LOGOUT_KEY) {
        this.onSignOut();
        return;
      }
      const route = item && item.route;
      if (!route || this.$route.path === route) return;
      this.$router.push(route).catch(() => {});
    },
    onSignOut() {
      signOut(this);
    },
  },
};
</script>

<style src="@routine-notes/ui/styles/app/views/Notifications.css"></style>
