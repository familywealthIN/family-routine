# @routine-notes/markdown-editor

A block editor in the style of Notion whose value is plain markdown, and a
light reader that shows the same markdown the same way. Built on Tiptap and
ProseMirror for Vue 2.

```vue
<markdown-editor v-model="description" label="Description" />
<markdown-view :source="description" />
```

```js
import { MarkdownEditor, MarkdownView, loadMarkdownEditor } from '@routine-notes/markdown-editor';
```

## What it can do

| Folder in `features/` | For the person writing |
|---|---|
| `slash` | `/` lists every kind of block, `:` finds an emoji. |
| `toolbar` | Select text to format it, link it or turn it into another block. |
| `blocks` | A handle beside each block to drag it, or open its menu: turn into, duplicate, delete. Escape selects a block, `⌘⇧↑` and `⌘⇧↓` move it. |
| `touchbar` | On phones, the same tools in a bar above the keyboard. |
| `lists` | Bulleted, numbered and to-do lists, nested with Tab. |
| `code` | Code blocks with a language, colours and a copy button. |
| `table` | Tables with grips to add, move, align and remove rows and columns. |
| `media` | Pictures that can be resized, and embeds such as YouTube. |
| `callout`, `toggle` | Coloured notes, and sections that fold. |
| `clipboard` | Paste from web pages, documents and spreadsheets; copies as markdown and as rich text. |

Typing markdown works too: `# `, `- `, `1. `, `[] `, `> `, ` ``` `, `---`,
`>> ` for a toggle, `**bold**`. `features/README.md` says how to add a feature.

## MarkdownEditor

Loaded the first time one is shown (`LazyMarkdownEditor.js`), as it is large.
Until then the text shows as `MarkdownView` draws it. If it cannot be loaded, a
plain text box takes its place. Call `loadMarkdownEditor()` to fetch it early.

| Prop | Default | |
|---|---|---|
| `value` | `''` | The markdown. |
| `variant` | `'default'` | `'compact'` has no block handles and a capped height, for a row in a form. |
| `configs` | `{}` | Overrides `placeholder`, `minHeight` and `maxHeight` of the variant, and adds `uploadImage`. |
| `editorKey` | `0` | Change it to start over with the current `value`, undo history included. |
| `autofocus` | `false` | `true`, `'start'`, `'end'`, or a point `{ x, y }` in the text. |
| `label` | `'Description'` | Accessible name. |
| `wrapperClass` | | Classes for the outer element. |

| Event | |
|---|---|
| `input` | The new markdown, whenever an edit changes it. Never on opening: a note that is opened and closed stays exactly as it was. |
| `focus`, `blur` | The DOM event. |
| `ready` | The Tiptap editor, once it is there. |

Methods: `focus(where)`, and `getEditorInstance()` for the Tiptap editor, or
`null` while there is none.

### Pictures

`configs.uploadImage(file)` stores a picture and resolves to its `https` URL;
`data:` URLs are refused, as they would bloat the note. Without it pictures are
added by URL only. **No screen of the app passes it yet**, as
the server has nowhere to put them.

### Styles

Text looks the same in the editor and the reader because both use
`styles/markdown-content.css`, under `.rn-markdown`. Never style one alone.

`--rn-md-gutter` is the room left of the text for the block handle, 28px. A host
where the text must not move when it turns into an editor sets it to less, as
`MarkdownField` in `packages/ui` does.

## MarkdownView

Read only, without Tiptap. Props `source` and `interactive`. With `interactive`
the reader can tick a to-do, and `input` carries the markdown with that one box
changed.

## What is stored

GitHub's markdown. HTML in a note is shown as text, never run. Four things are
the editor's own, chosen so that the note still reads well elsewhere:

| | Stored as |
|---|---|
| Callout | `> [!NOTE]`, also `TIP`, `IMPORTANT`, `WARNING`, `CAUTION` |
| Toggle | `> [!toggle]- Title`, or `+` when it starts open |
| Picture width | `![alt\|300](https://…)` |
| Embed | The `<iframe>` code of any `https` page outside the app (`features/media/embeds.js`). Only its address, title and size are read; the frame is drawn by the editor, in a sandbox. |

A page that its own site keeps out of frames stays blank, and no browser tells
the editor that it did. The app around the editor has to let frames load: see
`frame-src` in the web app's CSP. In a native app, frames must not reach the
app's plugins: see `apps/ios/App/App/MainViewController.swift`.

A block nobody edited is written back as it was, odd styles included. Markdown
the editor has no block for is kept, and edited as its source.

## Building it

webpack 4 cannot read some of the dependencies on its own. Spread
`markdownEditorAliases()` and `markdownEditorRules` from `webpack.js` into the
build config, as `apps/web-app/vue.config.js` and `apps/storybook` do. Do not use
`?.`, `??` or private fields in this package: webpack 4 cannot parse them.

## Testing

```
yarn test                                   Jest: markdown, commands
yarn test:ui                                Playwright: Chromium, WebKit, iPhone, Android
yarn harness                                http://localhost:6123/?value=…
```

Specs named `*.touch.spec.js` run on the two phones, the others on the two
desktop browsers. A feature's own specs turn on only that feature, so that they
say which one broke. `testing/` has those for everything together, and for
reading and writing looking the same.

| Variable | |
|---|---|
| `EVERYTHING=1` | Runs each feature's specs with all the others on too. Specs with `alone: true` stay as they are. |
| `APP=1` | Puts the app's global styles around the editor, Vuetify's among them. |
| `PORT=6130` | A harness of its own, beside another run. |
| `WORKERS=1` | For a busy machine. |

The harness takes `features`, `value`, `variant`, `view=1` for the reader below
the editor, `lazy=1` for the loading state, `app=1` for the app's global
styles, and `host`: `page`, `sheet`, `dialog`, or `field` for `MarkdownField` as
the app shows it.
