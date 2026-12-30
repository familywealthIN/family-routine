/* eslint-env jest */
/**
 * RoutinePointsSheet — taking points from other routines to make room for one.
 *
 * Locked here:
 *   1. it opens with a split that already works, so agreeing is one tap,
 *   2. it only ever takes: a routine goes down to 1 and back up to where it was,
 *   3. it cannot be confirmed while points are missing, and says how many are,
 *   4. a row the user set is theirs: changing the wanted points re-splits only
 *      while no row was touched, and the suggestion is one tap away after that,
 *   5. it writes nothing — `confirm` names just the routines that change.
 */
const Vue = require('vue');

const RoutinePointsSheet = require('./RoutinePointsSheet.vue').default;

Vue.config.productionTip = false;
Vue.config.devtools = false;

/** 100 points, out of time order on purpose. */
const OTHERS = [
  {
    id: 'gym', name: 'Gym', time: '19:00', points: 30,
  },
  {
    id: 'mp', name: 'Morning Pages', time: '06:30', points: 20,
  },
  {
    id: 'sw', name: 'Start Work', time: '09:00', points: 50,
  },
];

const render = (props = {}) => {
  const vm = new Vue({
    render: (h) => h(RoutinePointsSheet, {
      props: {
        open: true, routineName: 'Stretch', points: 10, room: 0, routines: OTHERS, ...props,
      },
    }),
  }).$mount();
  const sheet = vm.$children[0];
  const confirmed = [];
  sheet.$on('confirm', (event) => confirmed.push(event));
  return { el: vm.$el, sheet, confirmed };
};

const q = (el, testid) => el.querySelector(`[data-testid="${testid}"]`);
const text = (node) => (node ? node.textContent.replace(/\s+/g, ' ').trim() : null);
const click = (node) => node.dispatchEvent(new Event('click'));
const tick = () => Vue.nextTick();
const rows = (el) => Array.from(el.querySelectorAll('[data-testid="points-row"]'));
const row = (el, name) => rows(el).find((node) => text(node.querySelector('.rn-rps__name')) === name);
const values = (el) => rows(el).map((node) => [
  text(node.querySelector('.rn-rps__name')), text(q(node, 'points-value')),
]);
const press = async (node, testid, times = 1) => {
  for (let i = 0; i < times; i += 1) {
    click(q(node, testid));
    await tick(); // eslint-disable-line no-await-in-loop
  }
};

it('opens with a split that works, in the order of the day', () => {
  const { el } = render();
  expect(text(q(el, 'points-own'))).toContain('Stretch');
  expect(text(q(el, 'points-own-value'))).toBe('diamond10');
  expect(values(el)).toEqual([['Morning Pages', '20'], ['Start Work', '40'], ['Gym', '30']]);
  expect(text(q(row(el, 'Start Work'), 'points-was'))).toBe('· was 50');
  expect(q(row(el, 'Gym'), 'points-was')).toBe(null);
  expect(text(q(el, 'points-status'))).toBe('Takes 10 points');
});

it('hands back the points and only the routines that change', () => {
  const { el, confirmed } = render();
  click(q(el, 'points-confirm'));
  expect(confirmed).toEqual([{
    points: 10,
    moved: [{
      id: 'sw', name: 'Start Work', from: 50, to: 40,
    }],
  }]);
});

it('uses what the day still has first', () => {
  const { el } = render({ room: 7 });
  expect(text(q(el, 'points-status'))).toBe('Takes 3 points');
});

it('makes up for a day already over 100', () => {
  const { el, confirmed } = render({ room: -5 });
  click(q(el, 'points-confirm'));
  expect(confirmed[0].moved.reduce((sum, m) => sum + m.from - m.to, 0)).toBe(15);
});

it('cannot be confirmed while points are missing, and says how many', async () => {
  const { el, confirmed } = render();
  await press(row(el, 'Start Work'), 'points-up', 3);
  expect(text(q(el, 'points-status'))).toBe('3 points still to take');
  expect(q(el, 'points-confirm').disabled).toBe(true);
  click(q(el, 'points-confirm'));
  expect(confirmed).toEqual([]);

  await press(row(el, 'Gym'), 'points-down', 4);
  expect(text(q(el, 'points-status'))).toBe('Takes 11 points, 1 left over');
  expect(q(el, 'points-confirm').disabled).toBe(false);
});

it('never takes the last point, and never gives more than there was', async () => {
  const { el } = render({
    room: 0,
    points: 1,
    routines: [
      {
        id: 'a', name: 'A', time: '07:00', points: 2,
      },
      {
        id: 'b', name: 'B', time: '08:00', points: 2,
      },
    ],
  });
  expect(values(el)).toEqual([['A', '1'], ['B', '2']]);
  expect(q(row(el, 'A'), 'points-down').disabled).toBe(true);
  expect(q(row(el, 'B'), 'points-up').disabled).toBe(true);
  // Two points is all there is to have.
  await press(el, 'points-own-up', 5);
  expect(text(q(el, 'points-own-value'))).toBe('diamond2');
  expect(q(el, 'points-own-up').disabled).toBe(true);
});

it('follows the wanted points until a row is set by hand', async () => {
  const { el } = render();
  await press(el, 'points-own-up', 5);
  expect(values(el)).toEqual([['Morning Pages', '20'], ['Start Work', '35'], ['Gym', '30']]);

  await press(row(el, 'Morning Pages'), 'points-down');
  await press(el, 'points-own-up', 2);
  expect(values(el)).toEqual([['Morning Pages', '19'], ['Start Work', '35'], ['Gym', '30']]);
  expect(text(q(el, 'points-status'))).toBe('1 point still to take');
});

it('offers the suggested split only when the rows differ from it', async () => {
  const { el } = render();
  expect(q(el, 'points-suggest')).toBe(null);
  await press(row(el, 'Gym'), 'points-down');
  await press(el, 'points-suggest');
  expect(values(el)).toEqual([['Morning Pages', '20'], ['Start Work', '40'], ['Gym', '30']]);
  expect(q(el, 'points-suggest')).toBe(null);
});

it('goes on from a split chosen before', async () => {
  const { el } = render({ taken: { gym: 20 } });
  expect(values(el)).toEqual([['Morning Pages', '20'], ['Start Work', '50'], ['Gym', '20']]);
  await press(el, 'points-own-up');
  expect(values(el)).toEqual([['Morning Pages', '20'], ['Start Work', '50'], ['Gym', '20']]);
  expect(text(q(el, 'points-status'))).toBe('1 point still to take');
});

it('starts over on every open', async () => {
  const vm = new Vue({
    data: { open: true },
    render(h) {
      return h(RoutinePointsSheet, { props: { open: this.open, points: 10, routines: OTHERS } });
    },
  }).$mount();
  await press(row(vm.$el, 'Gym'), 'points-down', 3);
  vm.open = false;
  await tick();
  vm.open = true;
  await tick();
  expect(values(vm.$el)).toEqual([['Morning Pages', '20'], ['Start Work', '40'], ['Gym', '30']]);
});

it('names the button after what it does', () => {
  expect(text(q(render().el, 'points-confirm'))).toBe('Use these points');
  expect(text(q(render({ saves: true }).el, 'points-confirm'))).toBe('Save routine');
});

it('names every stepper after its routine', () => {
  const { el } = render();
  expect(q(row(el, 'Gym'), 'points-down').getAttribute('aria-label')).toBe('Fewer points for Gym');
  expect(q(el, 'points-own-up').getAttribute('aria-label')).toBe('More points for Stretch');
});
