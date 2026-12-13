/**
 * D-02 — the evening progress message's "still time for" must never name a
 * routine whose tick window (time + 30 min) closed hours before the message
 * goes out. The beta day that produced the ticket: the same eight routines as
 * D-01, with the evening message at 21:00, both untouched and in the shape the
 * real 26 Oct run printed ("+5 pts · 1 run kept alive · still time for …").
 */
const { planNotifications } = require('../src/lifecycle/planner');
const { withDefaults } = require('../src/lifecycle/prefs');
const { historyDates, toMinutes } = require('../src/cue/cueEngine');

const TZ = 'Asia/Kolkata';
const TODAY = '01-11-2026';
const NOW = new Date('2026-11-01T21:00:00+05:30');
// The beta account's eight routines, in time order. Only Sleep Time is still
// open at 21:00; Wind-down closed at 12:00.
const DAY = [
  ['wake', 'Wake Up', '06:00'], ['move', 'Morning movement', '06:00'],
  ['pay', 'Review payment', '06:00'], ['jog', 'Jogging', '06:15'],
  ['med', 'Meditation', '06:40'], ['work', 'Start Work', '09:00'],
  ['wind', 'Wind-down', '11:30'], ['sleep', 'Sleep Time', '23:00'],
].map(([_id, name, time]) => ({
  _id, name, time, points: 5,
}));
// The six the Done when forbids: everything that closed before 21:00 except
// Wind-down, which the ticket allows the clause to name.
const CLOSED = ['Wake Up', 'Morning movement', 'Review payment', 'Jogging', 'Meditation', 'Start Work'];

const input = (time, ticked = [], kept = []) => ({
  now: NOW,
  timezone: TZ,
  today: TODAY,
  nowMinute: toMinutes(time),
  prefs: withDefaults({}),
  items: DAY,
  routines: [
    ...historyDates(TODAY, 3).slice(1).map((date) => ({
      date,
      tasklist: DAY.map((i) => ({ _id: i._id, ticked: kept.includes(i._id) })),
    })),
    { date: TODAY, tasklist: DAY.map((i) => ({ _id: i._id, ticked: ticked.includes(i._id) })) },
  ],
  dayGoals: [],
  carryOver: [],
  weekGoals: [],
  chats: [],
  sentKeys: new Set(),
  sentToday: 0,
});
const eveningAt = (...args) => planNotifications(input(...args)).filter((n) => n.kind === 'evening')[0];

describe('D-02 evening still time for', () => {
  it('names the routine that can still be ticked, not the first unticked of the day', () => {
    const n = eveningAt('21:00');
    expect(n.title).toBe('Today: 0/8 routines');
    expect(n.body).toMatch('still time for Sleep Time — two minutes counts');
    CLOSED.forEach((name) => expect(n.body).not.toMatch(name));
  });

  it('keeps the points and run clauses honest while skipping the closed routines', () => {
    const n = eveningAt('21:00', ['wake'], ['wake']); // the real 26 Oct shape
    expect(n.title).toBe('Today: 1/8 routines');
    expect(n.body).toMatch('+5 pts');
    expect(n.body).toMatch('1 run kept alive');
    expect(n.body).toMatch('still time for Sleep Time');
    expect(n.body).not.toMatch('Wake Up');
  });

  it('omits the clause when the only open routine is ticked', () => {
    const n = eveningAt('21:00', ['sleep']);
    expect(n.title).toBe('Today: 1/8 routines');
    expect(n.body).not.toMatch('still time');
  });
});
