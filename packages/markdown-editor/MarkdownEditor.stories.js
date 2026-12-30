import { MarkdownEditor, MarkdownView } from './index';

export default {
  title: 'Editors/MarkdownEditor',
  component: MarkdownEditor,
  argTypes: {
    variant: {
      control: { type: 'select' },
      options: ['default', 'compact'],
    },
  },
};

const Template = (args, { argTypes }) => ({
  props: Object.keys(argTypes),
  components: { MarkdownEditor },
  data() {
    return { model: args.value || '' };
  },
  template: `
    <MarkdownEditor
      v-model="model"
      :variant="variant"
      :configs="configs"
    />
  `,
});

/** The editor, the reader below it, and the markdown that is saved. */
const WithReader = (args, { argTypes }) => ({
  props: Object.keys(argTypes),
  components: { MarkdownEditor, MarkdownView },
  data() {
    return { model: args.value || '' };
  },
  template: `
    <div>
      <MarkdownEditor v-model="model" :variant="variant" :configs="configs" />
      <hr style="margin: 24px 0">
      <MarkdownView :source="model" interactive @input="model = $event" />
      <hr style="margin: 24px 0">
      <pre style="white-space: pre-wrap">{{ model }}</pre>
    </div>
  `,
});

const example = (value, { template = Template, ...args } = {}) => {
  const story = template.bind({});
  story.args = {
    variant: 'default', configs: {}, value, ...args,
  };
  return story;
};

export const Default = example('# Hello\n\nStart writing your **goal** description.');

export const Compact = example('Short description — no block handles, capped height.', {
  variant: 'compact',
  configs: {
    minHeight: '80px',
    maxHeight: '160px',
    placeholder: 'Describe this entry…',
  },
});

export const Empty = example('');

export const TextAndHeadings = example([
  '# Run a half marathon',
  'Plain, **bold**, *slanted*, ~~struck~~, ++underlined++, ==marked==, `code` and a [link](https://example.com).',
  '## Why',
  'Select some of this text to format it.',
  '### Next',
  '> Little by little, a little becomes a lot.',
  '---',
  'Type / on an empty line for everything there is.',
].join('\n\n'));

export const Lists = example([
  '- Shoes\n  - Laces\n  - Socks\n- Water',
  '1. Warm up\n2. Run\n   1. Slowly\n   2. Then faster',
  '- [x] Sign up\n- [ ] Book the train\n  - [ ] Ask about the return',
].join('\n\n'));

export const CalloutsAndToggles = example([
  '> [!NOTE]\n> The start is at 09:00.',
  '> [!TIP]\n> Eat two hours before.',
  '> [!WARNING]\n> No headphones on the course.',
  '> [!toggle]+ What to pack\n> - [ ] Number and pins\n> - [ ] A dry shirt',
  '> [!toggle]- How to get there\n> Take the train to the stadium.',
].join('\n\n'));

export const CodeBlock = example('```js\nconst pace = minutes / kilometres; // per kilometre\nreturn pace.toFixed(1);\n```');

export const Table = example([
  '| Week | Distance | Done |',
  '| --- | ---: | :---: |',
  '| 1 | 12 km | **yes** |',
  '| 2 | 15 km | not yet |',
].join('\n'));

const PICTURE = 'https://picsum.photos/id/1036/800/500';

/**
 * Pictures come from the web, or from `configs.uploadImage`. Here a dropped or
 * pasted file is "stored" as another picture, as there is nowhere to put it.
 */
export const Pictures = example(`![Mountains|400](${PICTURE})\n\nDrop a picture here, or paste one.`, {
  configs: {
    uploadImage: () => new Promise((resolve) => {
      setTimeout(() => resolve('https://picsum.photos/id/1015/800/500'), 1000);
    }),
  },
});

/** Pasting the address of a video offers to turn it into this. */
export const Embed = example('<iframe width="560" height="315" src="https://www.youtube.com/embed/M7lc1UVf-VE" title="A video"></iframe>');

export const EditorAndReader = example([
  '## This week',
  '- [ ] Run 5 km\n- [x] Stretch',
  '> [!TIP]\n> Tick a box in either of them.',
].join('\n\n'), { template: WithReader });
