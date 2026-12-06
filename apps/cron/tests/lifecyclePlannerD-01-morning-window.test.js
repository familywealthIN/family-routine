/**
 * D-01 — the morning brief's "first up" must never name a routine whose tick
 * window (time + 30 min) closed before the brief goes out. The beta day that
 * produced the ticket: eight routines, three of them at 06:00, with the brief
 * at 07:00 and again with a 08:15 morning time.
 */
const { planNotifications } = require('../src/lifecycle/planner');
const { withDefaults } = require('../src/lifecycle/prefs');
const { historyDates, toMinutes } = require('../src/cue/cueEngine');

const TZ = 'Asia/Kolkata';
const TODAY = '02-11-2026';
const NOW = new Date('2026-11-02T07:00:00+05:30');
// The beta account's eight routines, in time order.
const DAY = [
  ['wake', 'Wake Up', '06:00'], ['move', 'Morning movement', '06:00'],
  ['pay', 'Review payment', '06:00'], ['jog', 'Jogging', '06:15'],
  ['med', 'Meditation', '06:40'], ['work', 'Start Work', '09:00'],
  ['wind', 'Wind-down', '11:30'], ['sleep', 'Sleep Time', '23:00'],
].map(([_id, name, time]) => ({
  _id, name, time, points: 5,
}));

const input = (time, prefs = {}) => ({
  now: NOW,
  timezone: TZ,
  today: TODAY,
  nowMinute: toMinutes(time),
  prefs: withDefaults(prefs),
  items: DAY,
  routines: [
    ...historyDates(TODAY, 3).slice(1).map((date) => ({ date, tasklist: DAY.map((i) => ({ _id: i._id })) })),
    { date: TODAY, tasklist: DAY.map((i) => ({ _id: i._id, ticked: false })) },
  ],
  dayGoals: [],
  carryOver: [],
  weekGoals: [],
  chats: [],
  sentKeys: new Set(),
  sentToday: 0,
});
const morningBody = (time, prefs) => planNotifications(input(time, prefs))
  .filter((n) => n.kind === 'morning')[0].body;

describe('D-01 morning first up', () => {
  it('names the first routine that can still be ticked, not the first of the day', () => {
    const body = morningBody('07:00');
    expect(body).toMatch('8 routines today');
    expect(body).toMatch('first up: Meditation at 06:40'); // closes 07:10
    expect(body).not.toMatch('Wake Up');
  });

  it('skips every routine whose window closed when the morning time is later', () => {
    const body = morningBody('08:15', { morningTime: '08:15' });
    expect(body).toMatch('first up: Start Work at 09:00');
    DAY.slice(0, 5).forEach((i) => expect(body).not.toMatch(i.name));
  });
});
