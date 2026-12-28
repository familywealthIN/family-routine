/* eslint-env jest */
/**
 * Who gets a routine's notification, and in what form, for each kind of person
 * using the app.
 *
 * `push.test.js` covers the pieces one at a time — a token list, a dead token,
 * a Live Activity start. This file covers the people: a user document is the
 * only record of what a person's phones can draw, so the same cue leaves the
 * cron as a different message for each of them, and the one way to know every
 * persona still gets something is to send to all of them and look.
 *
 * The three surfaces, as apps/cron/src/utils/push.js builds them:
 *
 *   notification   `notification` + `apns.aps.category`: iOS draws the buttons
 *                  on a long-press, Android shows none (it has no category).
 *   app-drawn      data-only, `display=app`: the Android build with
 *                  RoutineNotification.java draws it WITH the buttons.
 *   live-activity  an ActivityKit push-to-start: the buttons sit on the lock
 *                  screen of an iPhone on 17.2+, no long-press.
 *
 * The cue payloads below are the ones send-notification.js and
 * lifecycle-notifications.js really pass, so a change to either shape fails
 * here rather than in production.
 */
const {
  sendToUser, DEFAULT_CHANNEL, ALARM_CHANNEL,
} = require('../src/utils/push');
const { routineActions, routineRoute } = require('../src/cue/routineActions');

const DOMAIN = 'https://app.routine.note';
const NOW = new Date('2026-12-17T01:30:00Z');
const START_TOKEN = 'ab'.repeat(32);

const ok = (n) => ({ successCount: n, responses: Array.from({ length: n }, () => ({ success: true })) });

const makeDb = () => {
  const updateOne = jest.fn(() => Promise.resolve());
  return { db: { collection: () => ({ updateOne }) }, updateOne };
};

/**
 * Send one cue to one persona and report which surface each of their devices
 * was reached on. Everything succeeds, so a device missing from the map was
 * deliberately left out, not a failed send.
 */
async function deliver(user, cue) {
  const messaging = {
    sendEachForMulticast: jest.fn((message) => Promise.resolve(ok(message.tokens.length))),
    sendEach: jest.fn((messages) => Promise.resolve(ok(messages.length))),
  };
  const { db, updateOne } = makeDb();
  const result = await sendToUser({
    messaging, db, user, ...cue,
  });

  const surfaces = {};
  const messages = {};
  messaging.sendEachForMulticast.mock.calls.forEach(([message]) => {
    message.tokens.forEach((token) => {
      surfaces[token] = message.notification ? 'notification' : 'app-drawn';
      messages[token] = message;
    });
  });
  const live = messaging.sendEach.mock.calls.length ? messaging.sendEach.mock.calls[0][0] : [];
  live.forEach((message) => {
    surfaces[message.token] = 'live-activity';
    messages[message.token] = message;
  });

  return {
    surfaces, messages, result, updateOne,
  };
}

// --- the cues, exactly as the cron sends them -------------------------------

/** One routine's cue. `ai` is what the server could see about the routine. */
const routineCue = ({
  routineId = 'r-yoga', name = 'Yoga', time = '07:00', ai = {}, alarm = false,
} = {}) => {
  const actions = routineActions(ai);
  return {
    title: `${name}: fresh start`,
    body: 'Roll the mat out — that is the whole ask.',
    data: {
      click_action: DOMAIN,
      routineId,
      action: actions.action,
      aiLevel: actions.level,
      route: routineRoute(routineId, 'focus'),
      cue: 'everyday',
      copy: 'template',
    },
    category: actions.category,
    channel: alarm ? ALARM_CHANNEL : DEFAULT_CHANNEL,
    timeSensitive: alarm,
    alarm: alarm ? { routineId, time } : undefined,
    liveActivity: alarm ? undefined : { routineId, name, time },
    now: NOW,
  };
};

/** A morning / evening / streak notification: no routine, so no buttons. */
const lifecycleCue = (kind = 'morning') => ({
  title: 'Good morning',
  body: 'Three routines today. The first is Yoga at 07:00.',
  data: { click_action: DOMAIN, route: '/home', kind },
  priority: kind === 'streak' ? 'high' : 'normal',
  now: NOW,
});

// --- the people -------------------------------------------------------------

const PRIYA = {
  _id: 'u-priya',
  email: 'priya@example.com',
  notificationIds: ['priya-iphone'],
};

const ARJUN = {
  _id: 'u-arjun',
  email: 'arjun@example.com',
  notificationIds: ['arjun-iphone'],
  liveActivityTokens: [{ device: 'arjun-iphone', start: START_TOKEN }],
};

const MEERA = {
  _id: 'u-meera',
  email: 'meera@example.com',
  notificationIds: ['meera-iphone'],
  liveActivityTokens: [{ device: 'meera-iphone', start: START_TOKEN }],
  alarmDevices: [{
    device: 'meera-iphone',
    through: '2026-12-24T00:00:00Z',
    routines: ['r-yoga@07:00'],
  }],
};

const ROHAN = {
  _id: 'u-rohan',
  email: 'rohan@example.com',
  notificationIds: ['rohan-pixel'],
  notificationActionTokens: ['rohan-pixel'],
};

const SUNITA = {
  _id: 'u-sunita',
  email: 'sunita@example.com',
  notificationIds: ['sunita-moto'],
};

const KABIR = {
  _id: 'u-kabir',
  email: 'kabir@example.com',
  notificationIds: ['kabir-chrome'],
};

const DEV = {
  _id: 'u-dev',
  email: 'dev@example.com',
  notificationIds: ['dev-iphone', 'dev-pixel', 'dev-chrome'],
  notificationActionTokens: ['dev-pixel'],
  liveActivityTokens: [{ device: 'dev-iphone', start: START_TOKEN }],
};

const NADIA = {
  _id: 'u-nadia',
  email: 'nadia@example.com',
  notificationId: 'nadia-iphone',
};

/**
 * Named so a failure reads as a person rather than a fixture. Each line is a
 * device the app actually ships to, not a hypothetical.
 */
const PERSONAS = Object.freeze([
  { who: 'Priya, iPhone on iOS 16 — no Live Activity', user: PRIYA },
  { who: 'Arjun, iPhone on iOS 18 — Live Activity registered', user: ARJUN },
  { who: 'Meera, iPhone on iOS 26 — rings her alarms herself', user: MEERA },
  { who: 'Rohan, Android on the current build', user: ROHAN },
  { who: 'Sunita, Android on a build before the app drew its own cues', user: SUNITA },
  { who: 'Kabir, the web app only', user: KABIR },
  { who: 'Dev, iPhone and Android and a laptop', user: DEV },
  { who: 'Nadia, one device from before the token list existed', user: NADIA },
]);

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => console.log.mockRestore());

describe('a routine cue reaches each person on the surface their device can draw', () => {
  it('Priya: a notification — the buttons are behind a long-press, which is the bug this feature answers', async () => {
    const { surfaces, messages } = await deliver(PRIYA, routineCue());
    expect(surfaces).toEqual({ 'priya-iphone': 'notification' });
    expect(messages['priya-iphone'].apns.payload.aps.category).toBe('ROUTINE_ACTIONS');
  });

  it('Arjun: a Live Activity, so the buttons are on the lock screen with no long-press', async () => {
    const { surfaces, messages } = await deliver(ARJUN, routineCue());
    expect(surfaces).toEqual({ 'arjun-iphone': 'live-activity' });
    const { aps } = messages['arjun-iphone'].apns.payload;
    expect(aps.event).toBe('start');
    expect(aps.attributes).toEqual({ routineId: 'r-yoga', name: 'Yoga', time: '07:00' });
    // The alert is what makes it arrive like a notification rather than
    // appearing silently on a screen she is not looking at.
    expect(aps.alert).toEqual({ title: 'Yoga: fresh start', body: 'Roll the mat out — that is the whole ask.', sound: 'default' });
  });

  it('Meera: a Live Activity too — scheduling her own alarms only silences the alarm push', async () => {
    const { surfaces } = await deliver(MEERA, routineCue());
    expect(surfaces).toEqual({ 'meera-iphone': 'live-activity' });
  });

  it('Rohan: data-only, so his app draws the cue with the buttons itself', async () => {
    const { surfaces, messages } = await deliver(ROHAN, routineCue());
    expect(surfaces).toEqual({ 'rohan-pixel': 'app-drawn' });
    const message = messages['rohan-pixel'];
    expect(message.notification).toBeUndefined();
    // RoutineNotification.show() reads every one of these out of the data.
    expect(message.data).toMatchObject({
      display: 'app',
      title: 'Yoga: fresh start',
      body: 'Roll the mat out — that is the whole ask.',
      category: 'ROUTINE_ACTIONS',
      channel: DEFAULT_CHANNEL,
      routineId: 'r-yoga',
    });
    // Data-only has to wake the app to be seen at all.
    expect(message.android.priority).toBe('high');
  });

  it('Sunita: the ordinary notification, because her build would show a data-only message as nothing', async () => {
    const { surfaces, messages } = await deliver(SUNITA, routineCue());
    expect(surfaces).toEqual({ 'sunita-moto': 'notification' });
    expect(messages['sunita-moto'].notification).toEqual({
      title: 'Yoga: fresh start',
      body: 'Roll the mat out — that is the whole ask.',
    });
    expect(messages['sunita-moto'].android.notification.channelId).toBe(DEFAULT_CHANNEL);
  });

  it('Kabir: a notification carrying the link his browser opens on click', async () => {
    const { surfaces, messages } = await deliver(KABIR, routineCue());
    expect(surfaces).toEqual({ 'kabir-chrome': 'notification' });
    // Message-level, so every device in this batch carries it; only a web
    // token makes any use of it.
    expect(messages['kabir-chrome'].webpush).toEqual({
      fcmOptions: { link: `${DOMAIN}/home/r-yoga/focus?src=push` },
    });
  });

  it('Dev: three devices, three different messages, from one cue', async () => {
    const { surfaces, result } = await deliver(DEV, routineCue());
    expect(surfaces).toEqual({
      'dev-iphone': 'live-activity',
      'dev-pixel': 'app-drawn',
      'dev-chrome': 'notification',
    });
    expect(result).toEqual({ sent: 3, pruned: 0 });
  });

  it('Nadia: still reached, from the legacy single-token field alone', async () => {
    const { surfaces } = await deliver(NADIA, routineCue());
    expect(surfaces).toEqual({ 'nadia-iphone': 'notification' });
  });

  it('nobody is skipped, and nobody is sent to twice', async () => {
    const reached = await Promise.all(PERSONAS.map(async ({ who, user }) => {
      const { surfaces, result } = await deliver(user, routineCue());
      const devices = Object.keys(surfaces);
      return [who, { devices: devices.length, sent: result.sent }];
    }));
    expect(Object.fromEntries(reached)).toEqual({
      'Priya, iPhone on iOS 16 — no Live Activity': { devices: 1, sent: 1 },
      'Arjun, iPhone on iOS 18 — Live Activity registered': { devices: 1, sent: 1 },
      'Meera, iPhone on iOS 26 — rings her alarms herself': { devices: 1, sent: 1 },
      'Rohan, Android on the current build': { devices: 1, sent: 1 },
      'Sunita, Android on a build before the app drew its own cues': { devices: 1, sent: 1 },
      'Kabir, the web app only': { devices: 1, sent: 1 },
      'Dev, iPhone and Android and a laptop': { devices: 3, sent: 3 },
      'Nadia, one device from before the token list existed': { devices: 1, sent: 1 },
    });
  });
});

describe('an alarm cue', () => {
  const alarm = routineCue({ alarm: true });

  it('is silent on the iPhone that already rings it, and arrives on every other device', async () => {
    const meera = await deliver(MEERA, alarm);
    expect(meera.surfaces).toEqual({});
    expect(meera.result).toEqual({ sent: 0, pruned: 0 });

    const everyoneElse = await Promise.all(PERSONAS
      .filter(({ user }) => user !== MEERA)
      .map(async ({ who, user }) => {
        const { surfaces } = await deliver(user, alarm);
        return [who, Object.values(surfaces)];
      }));
    everyoneElse.forEach(([, delivered]) => {
      // An alarm has to ring, so it stays a notification even on a phone that
      // would take a Live Activity for an ordinary cue.
      expect(delivered.length).toBeGreaterThan(0);
      expect(delivered).not.toContain('live-activity');
    });
  });

  it('once her phone stops scheduling it, the push comes back', async () => {
    const expired = { ...MEERA, alarmDevices: [{ ...MEERA.alarmDevices[0], through: '2026-12-16T00:00:00Z' }] };
    const { surfaces } = await deliver(expired, alarm);
    expect(surfaces).toEqual({ 'meera-iphone': 'notification' });
  });

  it('a different routine at a different time is not the one she scheduled', async () => {
    const other = routineCue({ routineId: 'r-run', name: 'Run', time: '18:00', alarm: true });
    const { surfaces } = await deliver(MEERA, other);
    expect(surfaces).toEqual({ 'meera-iphone': 'notification' });
  });

  it('breaks through Focus and rings on the alarm channel', async () => {
    const { messages } = await deliver(SUNITA, alarm);
    const message = messages['sunita-moto'];
    expect(message.apns.payload.aps['interruption-level']).toBe('time-sensitive');
    expect(message.android.notification.channelId).toBe(ALARM_CHANNEL);
  });
});

describe('a lifecycle notification', () => {
  it('is the plain notification for everyone: no buttons to draw, nothing to put on a lock screen', async () => {
    const results = await Promise.all(PERSONAS.map(async ({ who, user }) => {
      const { surfaces } = await deliver(user, lifecycleCue());
      return [who, Array.from(new Set(Object.values(surfaces)))];
    }));
    results.forEach(([, delivered]) => expect(delivered).toEqual(['notification']));
  });

  it('carries no category, so no app draws buttons for it', async () => {
    const { messages } = await deliver(ROHAN, lifecycleCue());
    expect(messages['rohan-pixel'].apns.payload.aps.category).toBeUndefined();
    expect(messages['rohan-pixel'].data.display).toBeUndefined();
  });

  it('a streak goes high priority, a morning brief does not', async () => {
    const streak = await deliver(SUNITA, lifecycleCue('streak'));
    const morning = await deliver(SUNITA, lifecycleCue('morning'));
    expect(streak.messages['sunita-moto'].android.priority).toBe('high');
    expect(morning.messages['sunita-moto'].android.priority).toBe('normal');
  });
});

describe('the buttons a cue asks for follow how much AI the routine has', () => {
  const categoryFor = async (ai) => {
    const { messages } = await deliver(PRIYA, routineCue({ ai }));
    return messages['priya-iphone'].apns.payload.aps.category;
  };

  it('no AI, or AI without context: Do now · Complete', async () => {
    await expect(categoryFor({})).resolves.toBe('ROUTINE_ACTIONS');
    await expect(categoryFor({ hasAgent: false, hasAiContext: false })).resolves.toBe('ROUTINE_ACTIONS');
  });

  it('an agent to run: Start agent', async () => {
    await expect(categoryFor({ hasAgent: true })).resolves.toBe('AGENT_START_ACTIONS');
  });

  it('context but no agent yet: Build agent', async () => {
    await expect(categoryFor({ hasAiContext: true })).resolves.toBe('AGENT_BUILD_ACTIONS');
  });

  it('the Android build is told the same category, since it draws the set itself', async () => {
    const { messages } = await deliver(ROHAN, routineCue({ ai: { hasAgent: true } }));
    expect(messages['rohan-pixel'].data.category).toBe('AGENT_START_ACTIONS');
  });

  it('and so is the Live Activity, in its content state', async () => {
    const { messages } = await deliver(ARJUN, routineCue({ ai: { hasAiContext: true } }));
    expect(messages['arjun-iphone'].apns.payload.aps['content-state'].category).toBe('AGENT_BUILD_ACTIONS');
  });
});

describe('a person whose device is gone', () => {
  it('loses that device from every list, so the next send does not try it again', async () => {
    const messaging = {
      sendEachForMulticast: jest.fn(() => Promise.resolve({
        successCount: 0,
        responses: [{ success: false, error: { code: 'messaging/registration-token-not-registered' } }],
      })),
      sendEach: jest.fn(() => Promise.resolve(ok(0))),
    };
    const { db, updateOne } = makeDb();
    const zara = { _id: 'u-zara', email: 'zara@example.com', notificationIds: ['zara-old'] };
    await expect(sendToUser({
      messaging, db, user: zara, ...routineCue(),
    })).resolves.toEqual({ sent: 0, pruned: 1 });
    expect(updateOne).toHaveBeenCalledWith({ _id: 'u-zara' }, {
      $pull: {
        notificationIds: { $in: ['zara-old'] },
        notificationActionTokens: { $in: ['zara-old'] },
        liveActivityTokens: { device: { $in: ['zara-old'] } },
        alarmDevices: { device: { $in: ['zara-old'] } },
      },
    });
  });

  it('a quota or outage does not cost anyone a device', async () => {
    const messaging = {
      sendEachForMulticast: jest.fn(() => Promise.resolve({
        successCount: 0,
        responses: [{ success: false, error: { code: 'messaging/server-unavailable' } }],
      })),
      sendEach: jest.fn(() => Promise.resolve(ok(0))),
    };
    const { db, updateOne } = makeDb();
    await expect(sendToUser({
      messaging, db, user: PRIYA, ...routineCue(),
    })).resolves.toEqual({ sent: 0, pruned: 0 });
    expect(updateOne).not.toHaveBeenCalled();
  });
});
