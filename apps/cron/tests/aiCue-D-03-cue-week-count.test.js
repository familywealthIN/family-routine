const { buildCueContext, validateCue } = require('../src/cue/aiCue');
const { itemHistory, historyDates, nextTarget } = require('../src/cue/cueEngine');

// D-03: the cue claimed a rolling 7-day count as "this week". Wind-down was
// ticked 25-31 Oct and not once from 1 Nov, so on Thursday 5 Nov the week
// (Sun 1 Nov to Sat 7 Nov) holds none of those three ticks.
const TZ = 'Asia/Kolkata';
const ITEM = {
  _id: 'wd', name: 'Wind-down', time: '21:30', points: 10, steps: [],
};
const DONE = ['25-10-2026', '26-10-2026', '27-10-2026', '28-10-2026', '29-10-2026', '30-10-2026', '31-10-2026'];
const ctxFor = (today) => {
  const routines = historyDates(today).map((date) => ({
    date, tasklist: [{ _id: 'wd', ticked: DONE.includes(date) }],
  }));
  const history = itemHistory({
    itemId: 'wd', routines, today, timezone: TZ,
  });
  return buildCueContext({
    item: ITEM, history, kind: 'reward', nextTarget: nextTarget(history.streak),
  });
};
const body = (text, ctx) => validateCue({ title: 'Wind-down', body: text }, ctx);

describe('D-03: a rolling 7-day count is never a weekly one', () => {
  const thu = ctxFor('05-11-2026');
  const sun = ctxFor('01-11-2026');

  it('counts the week from Sunday, so /progress/week and the facts agree', () => {
    expect(thu.doneInLast7Days).toBe(3);
    expect(thu.doneThisWeek).toBe(0); // /progress/week for 1-5 Nov shows 0
    expect(thu.doneThisWeekIfDoneToday).toBe(1);
    expect(sun.doneThisWeek).toBe(0);
    // Only these two fields are weekly, and both count Sunday to today.
    expect(Object.keys(thu).filter((k) => /week/i.test(k)))
      .toEqual(['doneThisWeek', 'doneThisWeekIfDoneToday']);
  });

  it('rejects the beta copy, whichever side of "this week" the count sits', () => {
    expect(body("You've done Wind-down 3 times this week — keep it going.", thu)).toBe('not-this-week:3');
    expect(body("Wind-down: this week you've already done it 3 times.", thu)).toBe('not-this-week:3');
    expect(body('Your 3rd Wind-down this week is one tap away.', thu)).toBe('not-this-week:3');
    expect(body('7 wind-downs strong — one more and you\'re at 8 this week.', sun)).toBe('not-this-week:8');
    expect(body('Wind-down eight this week is in reach.', sun)).toBe('not-this-week:8');
  });

  it('still allows the last-7-days wording and a true weekly near-win', () => {
    expect(body('3 of the last 7 Wind-downs. Lights low: one more makes 1 this week.', thu)).toBeNull();
    expect(body('Seven of the last 7 — lights low, make it your first this week.', sun)).toBeNull();
    // A count in the clause after "this week" is not a weekly claim.
    expect(body('Wind-down: make it your first this week, 3 of the last 7 behind you.', thu)).toBeNull();
  });
});
