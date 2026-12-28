import GuidedTour from './GuidedTour.vue';

export default {
  title: 'Organisms/GuidedTour',
  component: GuidedTour,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    open: { control: 'boolean' },
    steps: { control: 'object' },
  },
};

// The tour points at whatever is on the page, so the story brings a small one.
const Template = (args, { argTypes }) => ({
  props: Object.keys(argTypes),
  components: { GuidedTour },
  template: `
    <div style="min-height: 100vh; padding: 32px; background: #f4f4f4; box-sizing: border-box">
      <div id="tour-card" style="max-width: 420px; padding: 24px; border-radius: 18px; background: #fff">
        <button id="tour-ring" type="button" style="width: 96px; height: 96px; border-radius: 50%; border: 8px solid #FF9800; background: #fff">Start</button>
        <div id="tour-list" style="margin-top: 24px; padding: 12px 0">Draft the project outline</div>
      </div>
      <GuidedTour v-bind="$props" @close="onClose" />
    </div>
  `,
  methods: {
    onClose(result) {
      console.log('close', result);
    },
  },
});

const STEPS = [
  {
    key: 'welcome', intro: true, title: 'Welcome to Home', body: 'Your routine is ready. Here’s a quick look at how your day works.', next: 'Show me around',
  },
  {
    key: 'swipe', target: '#tour-card', gesture: 'swipe', title: 'One routine at a time', body: 'Swipe the card left or right to see the rest of your day.',
  },
  {
    key: 'ring', target: '#tour-ring', round: true, title: 'Tap the ring to start', body: 'Choose what you’ll work on, then start.',
  },
  {
    key: 'list', target: '#tour-list', title: 'Fill in the checklist', body: 'Add what you want to get done in this slot.',
  },
];

export const Default = Template.bind({});
Default.args = { open: true, steps: STEPS };

export const SwipeGesture = Template.bind({});
SwipeGesture.args = { open: true, steps: STEPS.slice(1, 2) };
