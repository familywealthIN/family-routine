jest.mock('../../containers/AppShellContainer.vue', () => ({ render: () => null }));
jest.mock('../../utils/signOut', () => ({ signOut: jest.fn() }));
jest.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: jest.fn(() => true), getPlatform: jest.fn(() => 'ios') },
}));
jest.mock('../../services/pushService', () => ({
  __esModule: true, default: { check: jest.fn(), init: jest.fn() },
}));

/* eslint-disable import/first */
import Vue from 'vue';
import { Capacitor } from '@capacitor/core';
import pushService from '../../services/pushService';
import { setPushStatus } from '../../services/pushStatus';
import Notifications, { PREF_ROWS, UPDATE_NOTIFICATION_PREFS } from '../Notifications.vue';
/* eslint-enable import/first */

const vm = (mutate) => ({
  prefs: Notifications.data().prefs,
  $apollo: { mutate },
  $notify: jest.fn(),
});

describe('notification settings page', () => {
  it('lists every lifecycle notification, with times for morning and evening', () => {
    expect(PREF_ROWS.map((r) => r.key)).toEqual(['morning', 'plan', 'evening', 'streak', 'insights', 'reengage', 'missedEmail']);
    expect(PREF_ROWS.filter((r) => r.timeKey).map((r) => r.timeKey)).toEqual(['morningTime', 'eveningTime']);
  });

  it('saves one change at a time and takes the server\'s answer', async () => {
    const mutate = jest.fn(() => Promise.resolve({
      data: { updateNotificationPrefs: { ...Notifications.data().prefs, morning: false } },
    }));
    const self = vm(mutate);
    await Notifications.methods.setPref.call(self, 'morning', false);
    expect(mutate).toHaveBeenCalledWith({ mutation: UPDATE_NOTIFICATION_PREFS, variables: { prefs: { morning: false } } });
    expect(self.prefs.morning).toBe(false);
  });

  it('puts the switch back when the save fails', async () => {
    const self = vm(jest.fn(() => Promise.reject(new Error('offline'))));
    await Notifications.methods.setPref.call(self, 'evening', false);
    expect(self.prefs.evening).toBe(true);
    expect(self.$notify).toHaveBeenCalled();
  });
});

// Beta, 29 Dec 2026: all seven kinds showed as on for an account without a
// single phone, and nothing said that none of them would arrive.
describe('whether this device gets them', () => {
  let page;
  const render = () => {
    page = new Vue({
      extends: { ...Notifications, components: {}, created: undefined },
      components: { 'app-shell-container': { render(h) { return h('div', this.$slots.default); } } },
    }).$mount();
    return page.$el;
  };
  const notice = (el) => el.querySelector('[data-testid^="notifications-device-"]');
  const button = (el) => el.querySelector('[data-testid="notifications-device-action"]');
  const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); }; // eslint-disable-line no-await-in-loop

  beforeEach(() => {
    jest.clearAllMocks();
    Capacitor.isNativePlatform.mockReturnValue(true);
    Capacitor.getPlatform.mockReturnValue('ios');
    window.open = jest.fn();
    setPushStatus('');
  });
  afterEach(() => page.$destroy());

  it('says they are off and opens the iPhone settings', async () => {
    setPushStatus('off');
    const el = render();
    expect(notice(el).textContent).toContain('Notifications are off on this device');
    button(el).click();
    await settle();
    expect(window.open).toHaveBeenCalledWith('app-settings:', '_system');
  });

  it('asks again where the phone still would', async () => {
    setPushStatus('off', { canAsk: true });
    button(render()).click();
    await settle();
    expect(pushService.init).toHaveBeenCalled();
  });

  it('says where to look on Android, which has no address for its settings', () => {
    Capacitor.getPlatform.mockReturnValue('android');
    setPushStatus('off');
    const el = render();
    expect(notice(el).textContent).toContain('open Apps, routine-notes, Notifications');
    expect(button(el)).toBeNull();
  });

  it.each([
    ['failed', 'could not be set up'],
    ['unsaved', 'not linked to your account'],
  ])('gives the reason for a %s registration and tries again', async (state, words) => {
    setPushStatus(state, { reason: 'The network connection was lost.' });
    const el = render();
    expect(notice(el).textContent).toContain(words);
    expect(notice(el).textContent).toContain('The network connection was lost.');
    await settle();
    pushService.check.mockClear();
    button(el).click();
    await settle();
    expect(pushService.check).toHaveBeenCalledTimes(1);
  });

  it('looks again on opening and on coming back, and shows the new answer', async () => {
    setPushStatus('off');
    const el = render();
    await settle();
    expect(pushService.check).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(pushService.check).toHaveBeenCalledTimes(2);

    setPushStatus('ready');
    await Vue.nextTick();
    expect(notice(el).textContent).toContain('This device gets your notifications.');
    expect(button(el)).toBeNull();
  });

  it('says nothing in a browser, or before the phone has answered', async () => {
    expect(notice(render())).toBeNull();
    await settle();
    page.$destroy();
    Capacitor.isNativePlatform.mockReturnValue(false);
    pushService.check.mockClear();
    setPushStatus('failed');
    expect(notice(render())).toBeNull();
    await settle();
    expect(pushService.check).not.toHaveBeenCalled();
  });
});
