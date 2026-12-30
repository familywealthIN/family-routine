/**
 * Whether this phone can receive notifications, for Settings > Notifications.
 *
 * Setting a phone up takes three steps, and each can fail on its own: the
 * person allows notifications, the phone gets an address for them (its push
 * token), and the account learns that address (`registerDevicePush`). All
 * three used to end in the console, so a phone nothing could reach looked the
 * same as one that worked. The code doing each step reports here instead.
 */
import Vue from 'vue';
import { Capacitor } from '@capacitor/core';

/**
 * '' not known yet, 'ready', 'off' not allowed on the phone, 'failed' the
 * phone got no address, 'unsaved' the account could not be told about it.
 */
export const pushStatus = Vue.observable({
  state: '',
  /** Whether asking again can still show the phone's own dialog. */
  canAsk: false,
  /** What the system said about a failure, as it said it. */
  reason: '',
});

export function setPushStatus(state, { canAsk = false, reason = '' } = {}) {
  Object.assign(pushStatus, { state, canAsk, reason });
}

/**
 * The phone's own page for this app. iOS opens it by this address, which
 * Capacitor hands to the system; Android has no address for it.
 */
export const canOpenSettings = () => Capacitor.getPlatform() === 'ios';
export function openSettings() {
  window.open('app-settings:', '_system');
}
