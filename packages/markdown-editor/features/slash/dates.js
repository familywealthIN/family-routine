/**
 * Dates from the words people use for them: "tomorrow", "next fri", "in 3
 * days", "29 dec", "29/12/2026".
 *
 * All of it is calendar arithmetic on the person's own clock. Dates are held
 * at noon and moved by day numbers, never by milliseconds, so neither a time
 * zone nor a clock change can push one onto a neighbouring day.
 */
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const COUNTS = ['a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const UNITS = ['day', 'week', 'month', 'year'];
const ALIASES = { today: ['now'], tomorrow: ['tmr', 'tmrw'] };

const at = (year, month, day) => new Date(year, month, day, 12);

const addDays = (date, days) => (
  at(date.getFullYear(), date.getMonth(), date.getDate() + days)
);

/** 31 January and a month is the last day of February. */
function addMonths(date, months) {
  const last = at(date.getFullYear(), date.getMonth() + months + 1, 0);
  return at(last.getFullYear(), last.getMonth(), Math.min(date.getDate(), last.getDate()));
}

const add = (date, count, unit) => ({
  day: () => addDays(date, count),
  week: () => addDays(date, count * 7),
  month: () => addMonths(date, count),
  year: () => addMonths(date, count * 12),
}[unit]());

const daysBetween = (from, to) => Math.round((to - from) / 86400000);

/** `Tue, 29 Dec 2026` */
export const formatDate = date => [
  `${DAYS[date.getDay()].slice(0, 3)},`,
  date.getDate(),
  MONTHS[date.getMonth()].slice(0, 3),
  date.getFullYear(),
].join(' ');

function distance(date, today) {
  const days = daysBetween(today, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

const plural = (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'}`;

/** Dates with a name. The first nine are offered before anything is typed. */
function namedDates(today) {
  const day = offset => ({ title: DAYS[addDays(today, offset).getDay()], date: addDays(today, offset) });
  // The week starts on Monday, so on a Sunday "next Monday" is tomorrow.
  const nextMonday = addDays(today, 7 - ((today.getDay() + 6) % 7));
  const week = [0, 1, 2, 3, 4, 5, 6];
  return [
    { title: 'Today', date: today },
    { title: 'Tomorrow', date: addDays(today, 1) },
    { title: 'Yesterday', date: addDays(today, -1) },
    ...[2, 3, 4, 5, 6, 7].map(day),
    day(1),
    { title: 'Next week', date: addDays(today, 7) },
    { title: 'Next month', date: addMonths(today, 1) },
    ...week.map(offset => addDays(nextMonday, offset))
      .map(date => ({ title: `Next ${DAYS[date.getDay()]}`, date })),
    ...week.map(offset => addDays(today, offset - 7))
      .map(date => ({ title: `Last ${DAYS[date.getDay()]}`, date })),
    { title: 'In 3 days', date: addDays(today, 3) },
    { title: 'In 1 week', date: addDays(today, 7) },
    { title: 'In 2 weeks', date: addDays(today, 14) },
    { title: 'In 1 month', date: addMonths(today, 1) },
  ];
}

function byName(query, today) {
  const named = namedDates(today);
  if (!query) return named.slice(0, 9);
  // People disagree on whether "next Friday" can be this week's, so the coming
  // one is offered under it. Each shows its date.
  const [, , weekday] = /^(next|this) (\w+)$/.exec(query) || [];
  return named.filter(({ title }) => {
    const name = title.toLowerCase();
    return name.startsWith(query)
      || (ALIASES[name] || []).some(alias => alias.startsWith(query))
      || (weekday && DAYS.includes(title) && name.startsWith(weekday));
  }).sort((a, b) => !!weekday && b.title.startsWith('Next') - a.title.startsWith('Next'));
}

/** "in 3 days", "3 weeks ago", "in a month", "2d". */
function byCount(query, today) {
  const match = /^(in )?(?:(\d{1,3}) ?|([a-z]+)(?: |$))([a-z]*)( a(?:go?)?)?$/.exec(query);
  if (!match) return [];
  const [, ahead, digits, word, unit, past] = match;
  const count = digits ? Number(digits) : Math.max(1, COUNTS.indexOf(word));
  if ((word && !COUNTS.includes(word)) || (!unit && !ahead)) return [];
  const dates = [];
  UNITS.filter(name => `${name}s`.startsWith(unit)).forEach((name) => {
    if (!past) dates.push({ title: `In ${plural(count, name)}`, date: add(today, count, name) });
    if (!ahead) dates.push({ title: `${plural(count, name)} ago`, date: add(today, -count, name) });
  });
  return dates;
}

/** A date that exists, or null: 31 February does not. */
function realDate(year, month, day) {
  const date = at(year, month, day);
  const exists = date.getFullYear() === year && date.getMonth() === month && date.getDate() === day;
  return exists ? date : null;
}

/** 2026 and 26. Null while it is still being typed: 2, 202. */
function readYear(text = '') {
  if (/^\d{4}$/.test(text)) return Number(text);
  return /^\d{2}$/.test(text) ? 2000 + Number(text) : null;
}

/** Month numbers `text` can mean: "12", "dec", or "j" for three of them. */
function readMonths(text) {
  if (/^\d+$/.test(text)) return Number(text) >= 1 && Number(text) <= 12 ? [Number(text) - 1] : [];
  return MONTHS.map((name, month) => (name.toLowerCase().startsWith(text) ? month : -1))
    .filter(month => month >= 0);
}

/** "29 dec", "Dec 29, 2026", "29/12/26", "2026-12-29", and any of them half typed. */
function byDate(query, today) {
  const parts = query
    .replace(/^(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*,? (?=\d)/, '')
    .replace(/(\d)(?:st|nd|rd|th)\b/, '$1')
    .split(/[\s,/.-]+/);
  const [first, second, third] = parts;
  if (parts.length > 3 || !/^(\d{1,2}|\d{4}|[a-z]+)$/.test(first)
    || (second && !/^(\d{1,4}|[a-z]+)$/.test(second)) || (third && !/^\d{1,4}$/.test(third))) return [];

  const year = today.getFullYear();
  let wanted;
  let knownYear = readYear(third);
  if (/^\d{4}$/.test(first)) {
    knownYear = Number(first);
    wanted = (second ? readMonths(second) : [0]).map(month => [month, Number(third || 1)]);
  } else if (/^\d/.test(first)) {
    if (!second) {
      // The next time the month has that day.
      const dates = [0, 1, 2, 3].map(ahead => realDate(year, today.getMonth() + ahead, Number(first))
        || realDate(year + 1, today.getMonth() + ahead - 12, Number(first)));
      return dates.filter(date => date && date >= today).slice(0, 1);
    }
    wanted = readMonths(second).map(month => [month, Number(first)]);
    // 3/4 is 3 April, and to some 4 March.
    if (/^\d/.test(second)) wanted.push(...readMonths(first).map(month => [month, Number(second)]));
  } else {
    const isYear = second && second.length > 2;
    if (isYear) knownYear = readYear(second);
    wanted = readMonths(first).map(month => [month, second && !isYear ? Number(second) : 1]);
  }

  if (knownYear) return wanted.map(([month, day]) => realDate(knownYear, month, day)).filter(Boolean);
  // Without a year: the nearest one, then the runner-up if only the year is in doubt.
  const nearest = ([month, day]) => [0, 1, -1, 2, -2, 3, -3, 4, -4]
    .map(offset => realDate(year + offset, month, day))
    .filter(Boolean)
    .sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))
    .slice(0, wanted.length > 1 || !second ? 1 : 2);
  return wanted.reduce((all, each) => all.concat(nearest(each)), []);
}

/**
 * What `text` may mean on the day `now` falls on, most likely first:
 * `[{ title, note, date }]`. One of the first two is the date itself, the
 * other its name or how far away it is.
 */
export function suggestDates(text, now) {
  const today = at(now.getFullYear(), now.getMonth(), now.getDate());
  const query = text.toLowerCase().replace(/\s+/g, ' ').replace(/^ |[\s,/.-]+$/g, '');
  if (!query && text.trim()) return [];
  const seen = new Set();
  return [
    ...byName(query, today).map(each => ({ ...each, note: formatDate(each.date) })),
    ...(query ? byCount(query, today) : []).map(each => ({ ...each, note: formatDate(each.date) })),
    ...(query ? byDate(query, today) : [])
      .map(date => ({ title: formatDate(date), date, note: distance(date, today) })),
  ].filter(({ title }) => !seen.has(title) && seen.add(title)).slice(0, 12);
}
