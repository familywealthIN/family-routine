import RoutinePointsSheet from './RoutinePointsSheet.vue';

export default {
  title: 'Organisms/RoutinePointsSheet',
  component: RoutinePointsSheet,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    open: { control: 'boolean' },
    shell: { control: { type: 'select' }, options: ['phone', 'tablet', 'desktop'] },
    routineName: { control: 'text' },
    points: { control: 'number' },
    room: { control: 'number' },
    routines: { control: 'object' },
    taken: { control: 'object' },
    saves: { control: 'boolean' },
  },
};

const Template = (args, { argTypes }) => ({
  props: Object.keys(argTypes),
  components: { RoutinePointsSheet },
  template: '<RoutinePointsSheet v-bind="$props" @close="onEvent(\'close\')" @confirm="onEvent(\'confirm\', $event)" />',
  methods: {
    onEvent(name, payload) {
      console.log(name, payload);
    },
  },
});

const routines = [
  {
    id: 'wake', name: 'Wake up', time: '05:30', points: 10,
  },
  {
    id: 'jog', name: 'Jog', time: '07:15', points: 15,
  },
  {
    id: 'deep', name: 'Deep Work', time: '09:00', points: 40,
  },
  {
    id: 'workout', name: 'Workout', time: '19:30', points: 20,
  },
  {
    id: 'family', name: 'Family time', time: '21:00', points: 15,
  },
];

export const FullDayPhone = Template.bind({});
FullDayPhone.args = {
  open: true, shell: 'phone', routineName: 'Evening Stretch', points: 10, room: 0, routines, saves: true,
};

export const FullDayDesktop = Template.bind({});
FullDayDesktop.args = { ...FullDayPhone.args, shell: 'desktop' };

/** The user's own split, still two points short. */
export const PointsMissing = Template.bind({});
PointsMissing.args = {
  ...FullDayPhone.args, taken: { workout: 12 }, saves: false,
};
