/* eslint-env jest */
/**
 * GuidedTour — the page dimmed, one control lit, a card beside it.
 *
 * Guarded here: a step whose control is not on screen is dropped (and the count
 * with it) rather than lighting nothing; leaving always says how far the user
 * got; and the page behind stays out of reach while it is open.
 */
const Vue = require('vue');

const GuidedTour = require('./GuidedTour.vue').default;

Vue.config.productionTip = false;
Vue.config.devtools = false;

const STEPS = [
  {
    key: 'welcome', intro: true, title: 'Welcome', body: 'Hello', next: 'Show me around',
  },
  {
    key: 'ring', target: '#ring', round: true, title: 'Ring', body: 'Tap it',
  },
  {
    key: 'gone', target: '#gone', title: 'Gone', body: 'Not on this screen',
  },
  {
    key: 'list', target: ['#head', '#row'], title: 'List', body: 'Fill it', gesture: 'swipe',
  },
];

/** jsdom has no layout, so each control is told where it is. */
const control = (id, left, top, width, height) => {
  const el = document.createElement('button');
  el.id = id;
  el.getBoundingClientRect = () => ({
    left, top, width, height, right: left + width, bottom: top + height,
  });
  document.body.appendChild(el);
  return el;
};

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await Vue.nextTick(); // eslint-disable-line no-await-in-loop
};

const mounted = [];
const mount = async (props = {}) => {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  const host = new Vue({
    data: { props: { open: true, steps: STEPS, ...props }, closed: [] },
    render(h) {
      return h(GuidedTour, { props: this.props, on: { close: (e) => this.closed.push(e) } });
    },
  }).$mount(holder);
  mounted.push(host);
  await settle();
  return { host, tour: host.$children[0] };
};
const find = (id) => document.querySelector(`[data-testid="guided-tour${id}"]`);
const press = async (id) => {
  find(id).click();
  await settle();
};
const title = () => document.querySelector('.rn-tour__title').textContent;
const count = () => find('-count').textContent.trim().replace(/\s+/g, ' ');
const key = (init) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.activeElement.dispatchEvent(event);
  return event;
};

describe('OrganismGuidedTour', () => {
  beforeEach(() => {
    control('ring', 130, 180, 120, 120);
    control('head', 30, 350, 330, 20);
    control('row', 30, 440, 330, 60);
  });

  afterEach(() => {
    mounted.splice(0).forEach((host) => host.$destroy());
    document.body.innerHTML = '';
  });

  it('draws nothing until it is opened', async () => {
    const { host } = await mount({ open: false });
    expect(find('')).toBeNull();
    host.props.open = true;
    await settle();
    expect(title()).toBe('Welcome');
  });

  it('leaves the welcome and any missing control out of the count', async () => {
    await mount();
    expect(find('-count')).toBeNull();
    expect(find('-next').textContent).toBe('Show me around');
    await press('-next');
    expect(title()).toBe('Ring');
    expect(count()).toBe('1 of 2');
    await press('-next');
    expect(title()).toBe('List');
    expect(count()).toBe('2 of 2');
    expect(find('-next').textContent).toBe('Done');
  });

  it('lights the control, joining the boxes of a step with several', async () => {
    const { tour } = await mount();
    // The screen the hole is kept inside of; jsdom reports it as 0 x 0.
    tour.$refs.root.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844,
    });
    await press('-next');
    expect(find('-hole').style).toMatchObject({
      left: '124px', top: '174px', width: '132px', height: '132px', borderRadius: '50%',
    });
    expect(find('-hand')).toBeNull();
    await press('-next');
    expect(find('-hole').style).toMatchObject({
      left: '24px', top: '344px', width: '342px', height: '162px',
    });
    expect(find('-hand')).not.toBeNull();
  });

  it('goes back, and keeps its place when the steps change under it', async () => {
    const { host } = await mount();
    await press('-next');
    await press('-next');
    await press('-back');
    expect(title()).toBe('Ring');
    host.props.steps = STEPS.slice(1);
    await settle();
    expect(title()).toBe('Ring');
  });

  it('says whether the user reached the end, and where they left', async () => {
    const first = await mount();
    await press('-next');
    await press('-skip');
    expect(first.host.closed).toEqual([{ completed: false, step: 'ring' }]);
    first.host.props.open = false;
    await settle();

    const second = await mount();
    await press('-next');
    await press('-next');
    expect(find('-skip')).toBeNull();
    await press('-next');
    expect(second.host.closed).toEqual([{ completed: true, step: 'list' }]);
  });

  it('skips on Escape, unless something else already took the key', async () => {
    const { host } = await mount();
    const taken = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    taken.preventDefault();
    document.dispatchEvent(taken);
    expect(host.closed).toEqual([]);
    key({ key: 'Escape' });
    expect(host.closed).toEqual([{ completed: false, step: 'welcome' }]);
  });

  it('keeps Tab off the page behind, and hands focus back at the end', async () => {
    const opener = document.getElementById('ring');
    opener.focus();
    const { host } = await mount();
    expect(document.activeElement).toBe(find('-card'));
    key({ key: 'Tab' });
    expect(document.activeElement).toBe(find('-skip'));
    find('-next').focus();
    expect(key({ key: 'Tab' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(find('-skip'));
    key({ key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(find('-next'));
    host.props.open = false;
    await settle();
    expect(document.activeElement).toBe(opener);
  });

  it('stops measuring and listening once closed', async () => {
    const { host, tour } = await mount();
    host.props.open = false;
    await settle();
    const measure = jest.spyOn(document, 'querySelector');
    tour.measure();
    expect(measure).not.toHaveBeenCalled();
    measure.mockRestore();
    key({ key: 'Escape' });
    expect(host.closed).toEqual([]);
  });
});
