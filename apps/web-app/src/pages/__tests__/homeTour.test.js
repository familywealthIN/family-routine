/* eslint-env jest */
/**
 * The Home tour, from the page's side: who gets it, when it may cover Home, and
 * that every control it points at is still there to point at.
 */
jest.mock('vue-radar', () => ({ __esModule: true, default: {} }));
jest.mock('vue-easymde', () => ({ __esModule: true, default: {} }));
jest.mock('@codetrix-studio/capacitor-google-auth', () => ({ GoogleAuth: {} }));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock('../../blob/config', () => ({ gauthOption: {}, graphQLUrl: '' }), { virtual: true });

const fs = require('fs');
const path = require('path');
const { homeTourSteps } = require('@routine-notes/ui/constants/homeTour');
const { HOME_TOUR_LINK } = require('@routine-notes/ui/constants/about');
const RoutineFocus = require('../RoutineFocus.vue').default;
const {
  HOME_TOUR_KEY, oweHomeTour, isHomeTourOwed, settleHomeTour,
} = require('../../utils/homeTour');

const { computed, methods } = RoutineFocus;
const ME = 'me@example.com';

describe('who is owed the tour', () => {
  beforeEach(() => localStorage.clear());

  it('is owed from the wizard until it is settled', () => {
    expect(isHomeTourOwed(ME)).toBe(false);
    oweHomeTour(ME);
    expect(isHomeTourOwed(ME)).toBe(true);
    settleHomeTour();
    expect(isHomeTourOwed(ME)).toBe(false);
  });

  it('is not inherited by the next account on the device', () => {
    oweHomeTour(ME);
    expect(isHomeTourOwed('other@example.com')).toBe(false);
    expect(isHomeTourOwed('')).toBe(false);
  });

  it('never throws when storage is unavailable', () => {
    const blocked = () => { throw new Error('denied'); };
    const spies = ['getItem', 'setItem', 'removeItem']
      .map((name) => jest.spyOn(Storage.prototype, name).mockImplementation(blocked));
    expect(() => oweHomeTour(ME)).not.toThrow();
    expect(isHomeTourOwed(ME)).toBe(false);
    expect(() => settleHomeTour()).not.toThrow();
    spies.forEach((spy) => spy.mockRestore());
  });

  it('is handed over by the wizard before it leaves for Home', () => {
    const wizard = fs.readFileSync(path.resolve(__dirname, '../WelcomeWizard.vue'), 'utf8');
    const owe = wizard.indexOf('oweHomeTour(getSessionItem(GC_USER_EMAIL))');
    expect(owe).toBeGreaterThan(-1);
    expect(wizard.indexOf("this.$router.push('/home')", owe)).toBeGreaterThan(owe);
  });
});

describe('when Home starts it', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  const page = (query = {}) => ({
    userEmail: ME,
    tourDue: false,
    shell: 'phone',
    tracked: [],
    $route: { query, params: {} },
    $router: { replace: jest.fn(() => Promise.resolve()) },
    trackUserInteraction(name, type, params) { this.tracked.push([name, params]); },
  });
  const schedule = (vm) => {
    methods.scheduleTour.call(vm);
    jest.runAllTimers();
    return vm.tourDue;
  };

  it('stays away from an account that was never owed it', () => {
    expect(schedule(page())).toBe(false);
  });

  it('comes up for a new user', () => {
    oweHomeTour(ME);
    expect(schedule(page())).toBe(true);
  });

  it('replays from About for anyone, and takes the request off the URL', () => {
    const query = Object.fromEntries(new URL(HOME_TOUR_LINK.route, 'http://x').searchParams);
    const vm = page(query);
    expect(schedule(vm)).toBe(true);
    expect(vm.$router.replace).toHaveBeenCalledWith('/home');
  });

  it('is settled by finishing and by skipping, and tells them apart', () => {
    [[true, 'home_tour_completed'], [false, 'home_tour_skipped']].forEach(([completed, event]) => {
      oweHomeTour(ME);
      const vm = page();
      schedule(vm);
      methods.onTourClose.call(vm, { completed, step: 'ring' });
      expect(vm.tourDue).toBe(false);
      expect(localStorage.getItem(HOME_TOUR_KEY)).toBeNull();
      expect(vm.tracked).toEqual([[event, { step: 'ring', shell: 'phone' }]]);
    });
  });

  const settled = {
    tourDue: true,
    liveRoutine: { id: 'r' },
    focusRow: { id: 'a' },
    showGoalsSkeleton: false,
    $route: { params: {} },
    openGoalItemId: null,
  };
  const open = (over = {}) => computed.tourOpen.call({ ...settled, ...over });

  it('waits for a settled Home with nothing else open', () => {
    expect(open()).toBe(true);
    expect(open({ tourDue: false })).toBe(false);
    expect(open({ liveRoutine: null })).toBe(false);
    expect(open({ focusRow: null })).toBe(false);
    expect(open({ showGoalsSkeleton: true })).toBe(false);
    expect(open({ $route: { params: { action: 'skip' } } })).toBe(false);
    expect(open({ openGoalItemId: 'g1' })).toBe(false);
    ['drawerOpen', 'actionSheetOpen', 'inboxOpen', 'skipSheetOpen', 'paywallDrawerOpen']
      .forEach((flag) => expect(open({ [flag]: true })).toBe(false));
  });
});

/**
 * A step whose control is missing is dropped on screen, so a rename would lose
 * it without anyone noticing. The rail and sidebar build their test ids from the
 * nav key, so those are checked by their pattern.
 */
describe('what it points at', () => {
  const root = path.resolve(__dirname, '../../../../..');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const sources = [
    'apps/web-app/src/pages/RoutineFocus.vue',
    ...fs.readdirSync(path.join(root, 'packages/ui/organisms'))
      .concat(fs.readdirSync(path.join(root, 'packages/ui/molecules')))
      .reduce((files, name) => files.concat(
        ['organisms', 'molecules'].map((kind) => `packages/ui/${kind}/${name}/${name}.vue`),
      ), [])
      .filter((file) => fs.existsSync(path.join(root, file))),
  ].map(read).join('\n');

  const exists = (selector) => {
    const id = (selector.match(/data-testid="([^"]+)"/) || [])[1];
    if (!id) return new RegExp(`class="[^"]*${selector.slice(1)}[\\s"]`).test(sources);
    const stem = id.replace(/-goals$/, '');
    return sources.includes(`data-testid="${id}"`) || sources.includes(`\`${stem}-\${`);
  };

  it.each(['phone', 'tablet', 'desktop'])('finds every control on %s', (shell) => {
    const selectors = homeTourSteps(shell)
      .reduce((all, step) => all.concat(step.target || [], step.reveal || []), []);
    expect(selectors.length).toBeGreaterThan(6);
    expect(selectors.filter((selector) => !exists(selector))).toEqual([]);
  });

  it('teaches the swipe on a phone and the list everywhere else', () => {
    const keys = (shell) => homeTourSteps(shell).map((step) => step.key);
    expect(keys('phone')).toEqual(['welcome', 'swipe', 'ring', 'checklist', 'chat', 'week', 'goals']);
    expect(keys('desktop')).toEqual(['welcome', 'rail', 'ring', 'checklist', 'chat', 'week', 'goals']);
  });
});
