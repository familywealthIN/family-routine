/**
 * One of everything the editor has, in the editor's own style of markdown.
 * No two words are the same, so that a spec can find each of them again.
 */
const { picture } = require('../features/media/fakeWeb');

const TEXT = [
  '# Title',
  'Plain with **bold**, *slanted*, ~~struck~~, ++under++, ==marked==, `inline`, H~2~O, x^squared^ and [link](https://example.com).',
  '## Second',
  'Broken\nline and a rather longish paragraph whose sentences wrap around onto another row whenever this page gets narrow enough',
  '### Third',
  '- bullet\n  - nested\n    - deeper\n- sibling',
  '1. first\n2. next\n   1. inner',
  '- [ ] todo\n- [x] done\n  - [ ] subtask',
  '#### Fourth',
  '> quoted\n>\n> twice',
  '> [!TIP]\n> advice\n>\n> - listed',
  '> [!toggle]+ Summary\n> hidden\n>\n> - [ ] boxed',
  '```js\nconst answer = 42; // comment\nreturn answer2;\n```',
  '| left | centre | right |\n| --- | :---: | ---: |\n| cell | **heavy** | 12 |\n| lower | `mono` | 345 |',
  '---',
  'closing',
].join('\n\n');

const PICTURE = `![landscape|200](${picture(400, 200)})`;

module.exports = { PICTURE, TEXT };
