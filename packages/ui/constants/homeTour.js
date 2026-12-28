/**
 * The Home tour's steps: what a new user is shown the first time they land on
 * Home after the setup wizard, and again from About's "Take the Home tour".
 *
 * Each step points at a control that is really on screen (`target`, a selector
 * or a list whose boxes are joined), because the tour explains Home by standing
 * next to it. A target that is missing drops its step, so a renamed test id
 * would lose a step in silence — `homeTour.test.js` in the web app checks that
 * every one still exists.
 *
 * Phone and large shells differ in two places only: the phone switches routines
 * by swiping the card while the large shells list them, and each shell draws its
 * own nav.
 */

const WELCOME = {
  key: 'welcome',
  intro: true,
  title: 'Welcome to Home',
  body: 'Your routine is ready. Here’s a quick look at how your day works.',
  next: 'Show me around',
};

const SWIPE = {
  key: 'swipe',
  target: '[data-testid="deck-stage"]',
  gesture: 'swipe',
  title: 'One routine at a time',
  body: 'This card follows the clock and shows what you should be on now. Swipe it left or right to see the rest of your day.',
};

const RAIL = {
  key: 'rail',
  target: '.rn-rail',
  title: 'Your day, in order',
  body: 'Home follows the clock and opens what you should be on now. Pick any routine here to look ahead or back.',
};

const RING = {
  key: 'ring',
  target: '[data-testid="routine-focus-ring"]',
  round: true,
  title: 'Tap the ring to start',
  body: 'Choose what you’ll work on, then start. Starting on time earns points, and a start is final for the day.',
};

const CHECKLIST = {
  key: 'checklist',
  target: ['.rn-focus-card__checklist-head', '[data-testid="add-task-row"]'],
  // The row sits in the card's own scroller, which opens at its newest message.
  reveal: '[data-testid="add-task-row"]',
  title: 'Fill in the checklist',
  body: 'Add what you want to get done in this slot, and tick each task off as you finish it.',
};

const CHAT = {
  key: 'chat',
  target: '.rn-composer',
  title: 'Chat about the routine',
  body: 'Start the routine first, then ask for ideas or help with it here.',
};

const WEEK = {
  key: 'week',
  title: 'See your week',
  body: 'Each ring shows how a day went. Tap a day to open it. Need a day off? Press and hold today to skip it.',
};

const GOALS = {
  key: 'goals',
  title: 'Plan from Goals',
  body: 'Break a year goal down into month, week and day tasks. Link a task to a routine and it shows up on that card.',
};

const GOALS_TARGET = {
  phone: '[data-testid="home-bottom-nav"] [value="/goals"]',
  tablet: '[data-testid="shell-rail-goals"]',
  desktop: '[data-testid="shell-row-goals"]',
};

/** @param {'phone'|'tablet'|'desktop'} shell */
export function homeTourSteps(shell) {
  const phone = shell === 'phone';
  return [
    WELCOME,
    phone ? SWIPE : RAIL,
    RING,
    CHECKLIST,
    CHAT,
    { ...WEEK, target: phone ? '[data-testid="week-strip"]' : '.rn-home__header-week' },
    { ...GOALS, target: GOALS_TARGET[shell] || GOALS_TARGET.phone },
  ];
}

export default homeTourSteps;
