/* eslint-env jest */
/**
 * Setting a phone up for notifications. Beta, 29 Dec 2026: every way it can
 * fail ended in the console, so Settings showed all notifications on for an
 * account no phone was registered to.
 */
jest.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: jest.fn(() => true), getPlatform: jest.fn(() => 'ios') },
  registerPlugin: jest.fn(() => ({})),
}));
jest.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    requestPermissions: jest.fn(),
    checkPermissions: jest.fn(),
    register: jest.fn(),
    addListener: jest.fn(),
  },
}));
jest.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    requestPermissions: jest.fn(() => Promise.resolve({ display: 'granted' })),
    registerActionTypes: jest.fn(() => Promise.resolve()),
    addListener: jest.fn(),
  },
}));

/* eslint-disable import/first */
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import pushService from '../pushService';
import { pushStatus, setPushStatus } from '../pushStatus';
/* eslint-enable import/first */

const permission = (receive) => {
  PushNotifications.requestPermissions.mockImplementation(() => Promise.resolve({ receive }));
  PushNotifications.checkPermissions.mockImplementation(() => Promise.resolve({ receive }));
};

describe('pushService — setting the phone up', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    pushService.isInitialized = false;
    PushNotifications.register.mockImplementation(() => Promise.resolve());
    setPushStatus('');
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('says notifications are off, and that only the phone’s settings can change it', async () => {
    permission('denied');
    await pushService.init();
    expect(PushNotifications.register).not.toHaveBeenCalled();
    expect(pushStatus).toMatchObject({ state: 'off', canAsk: false });
  });

  it('says so when the phone would still ask', async () => {
    permission('prompt');
    await pushService.init();
    expect(pushStatus).toMatchObject({ state: 'off', canAsk: true });
  });

  it('catches up on the whole start once they are allowed, without a restart', async () => {
    permission('denied');
    await pushService.init();
    permission('granted');
    await pushService.check();
    expect(pushStatus.state).toBe('');
    expect(PushNotifications.register).toHaveBeenCalledTimes(1);
    expect(PushNotifications.addListener).toHaveBeenCalledTimes(2);
    expect(LocalNotifications.registerActionTypes).toHaveBeenCalledTimes(1);
  });

  it('starts once when the app and the settings page ask together', async () => {
    permission('granted');
    await Promise.all([pushService.init(), pushService.check(), pushService.init()]);
    expect(PushNotifications.addListener).toHaveBeenCalledTimes(2);
  });

  it('leaves a phone that is set up alone, until its permission is taken away', async () => {
    permission('granted');
    await pushService.init();
    setPushStatus('ready');
    await pushService.check();
    expect(PushNotifications.register).toHaveBeenCalledTimes(1);

    permission('denied');
    await pushService.check();
    expect(pushStatus.state).toBe('off');
  });

  it('asks for the address again after a failure', async () => {
    permission('granted');
    await pushService.init();
    setPushStatus('failed', { reason: 'no network' });
    await pushService.check();
    expect(PushNotifications.register).toHaveBeenCalledTimes(2);
    expect(pushStatus).toMatchObject({ state: '', reason: '' });
  });

  it('counts no answer as a failure', async () => {
    permission('granted');
    await pushService.init();
    expect(pushStatus.state).toBe('');
    jest.advanceTimersByTime(15000);
    expect(pushStatus.state).toBe('failed');
  });

  it('keeps an answer that came in time', async () => {
    permission('granted');
    await pushService.init();
    setPushStatus('ready');
    jest.advanceTimersByTime(15000);
    expect(pushStatus.state).toBe('ready');
  });

  it('reports a start that threw', async () => {
    permission('granted');
    PushNotifications.register.mockImplementation(() => Promise.reject(new Error('no Google Play services')));
    await pushService.init();
    expect(pushStatus).toMatchObject({ state: 'failed', reason: 'no Google Play services' });
  });
});
