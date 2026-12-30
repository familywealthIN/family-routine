# Features

Each folder here is one thing the editor can do. A feature is a plain object
that adds to the core; the core knows none of them by name. Take one out of
`index.js` and the editor still works, and markdown it can no longer show is
kept as its source.

```
features/<name>/
  index.js          the feature (default export), for the editor
  view.js           its markdown syntax only, when it has any, for MarkdownView
  *.vue, *.js       whatever it needs
  style.css         its styles; no <style> blocks in components
  <name>.test.js    Jest: markdown round trips, commands
  <name>.spec.js    Playwright: what a person does, in Chromium and WebKit
  <name>.touch.spec.js   the same on a phone, when it differs there
```

`index.js` in this folder lists them all, and `view.js` those with markdown of
their own. Features never import each other. They may import from `core/` and
`testing/`.

## Rules

1. **Markdown is the value.** No HTML, no private syntax another renderer would
   show as garbage. If GitHub shows something sensible, it is fine.
2. **Text is never lost.** Whatever the feature reads, it writes back so that it
   reads the same. `testing/` has `rewrite`, `readsAs` and `openEditor` for this.
3. **Edit looks like Preview.** Anything that affects how content looks goes in
   styles both share (`view.js` imports `style.css`), under `.rn-markdown`. Font,
   size, line height and margins must be equal in the editor and the view.
4. **User text never becomes markup.** `html` is off. A renderer rule escapes
   everything it prints (`md.utils.escapeHtml`) and checks every URL.
5. **`view.js` stays light.** No Tiptap, no ProseMirror, no Vue components.
6. **Popups go through `FloatingPanel`.** The editor lives in sheets and dialogs
   that close on Escape and on outside clicks and clip their overflow.
7. Hover styles only under `@media (hover: hover) and (pointer: fine)`. Targets
   are at least 40px on touch. Every control has an accessible name.

## The feature object

Every field is optional except `name`.

| Field | What it is |
|---|---|
| `name` | The folder's name. |
| `markdownIt(md)` | markdown-it plugin for both editor and view. |
| `markdownItEditor(md)`, `markdownItView(md)` | The same for one of them. |
| `mount(root, { source, interactive, change })` | View only. Adds behaviour to rendered HTML; returns a cleanup function. `change(markdown)` when `interactive`. |
| `tokens` | Token name to `{ block, node, mark, getAttrs, ignore }`, as in prosemirror-markdown's `MarkdownParser`. |
| `handlers` | Token name to `(state, token, tokens, index)`, for tokens that need code. |
| `nodes` | Node name to `(state, node, parent, index)`, as in prosemirror-markdown's serializer, with the additions below. |
| `marks` | Mark name to `{ open, close, mixable, expelEnclosingWhitespace }`. |
| `gap(previous, node, parent)` | Newlines between two sibling blocks, when not the usual 2. |
| `alternating` | Node names that join up in markdown when two follow each other. The second is written with `state.alternate` true and must look different (`*` for `-`). |
| `placeholder({ editor, node, pos })` | Hint for an empty textblock, or `''`. |
| `extensions(context)` | Tiptap extensions. |
| `ui` | Vue components mounted once beside the text, with props `editor` and `context`. A component option `variants: ['default']` limits where. |
| `blocks` | Block kinds for menus and shortcuts, below. |

`context` is `{ variant, placeholder, blocks, root, isTouch, uploadImage(file),
canUploadImage() }`. `variant` is `'default'` or `'compact'`; `root` is the
editor's outer element; `blocks` is every feature's block kinds, sorted. In a
Jest test that calls `openEditor`, only what the test passes is there.

### Writing a node

`state` is prosemirror-markdown's `MarkdownSerializerState`, with:

- `state.renderText(node, { after, cell })` for a textblock's content. It
  escapes only when it must. `after` is the marker the text follows (`'- '`),
  since that decides what needs escaping. `cell: true` in a table cell.
- `state.renderContent(node)` for a node's blocks. Keeps empty paragraphs.
- `state.wrapBlock('> ', null, node, () => state.renderContent(node))`.
- `state.alternate`, see `alternating`.

A block that fails to parse, or whose content does not fit the schema, becomes
a `rawBlock` holding its source. A block nobody edited is written back from its
source, so odd styles survive. Both are the core's doing.

### Block kinds

```js
{
  id: 'callout',
  title: 'Callout', hint: 'Make a note stand out',   // sentence case, short
  icon: 'lightbulb',            // Material Icons name, or glyph: 'H1'
  keywords: ['note', 'tip'],
  markdown: '> [!NOTE]',        // what a person would type for it
  shortcut: 'Mod-Alt-7',        // the core binds it
  group: 'Basic blocks',        // or 'Lists', 'Media', 'Advanced'
  order: 55,
  turnInto: true,               // text blocks can become this
  matches: (node, parent) => node.type.name === 'callout',
  command: (chain, editor) => chain.wrapIn('callout'),
}
```

With `turnInto`, the block is plain paragraphs when `command` runs. Without it,
the cursor is on an empty paragraph, where the block belongs.

Orders in use: text 10, headings 11-13, lists 20-22, toggle 30, quote 50,
callout 55, divider 60, code 70, table 80, image 90, embed 91.
Shortcuts in use: `Mod-Alt-0..3` text and headings, `4` to-do, `5` bulleted,
`6` numbered, `7` toggle, `8` code, `9` callout, `Mod-Shift-b` quote.

From `core/blocks`: `insertBlock(editor, block, { range })`,
`turnInto(editor, block)`, `blockAt($pos, blocks)`, `canHoldBlocks($pos)`.
From `core/marks`: `marks`, the formatting buttons.
Command `toText()`: selected blocks to paragraphs, out of lists and quotes. A
callout or toggle whose first line is selected is taken apart.

### Talking to other features

By event on the editor, so a missing feature is only a button that does
nothing. Emit with `editor.emit(name, payload)`.

| Event | Answered by | Does |
|---|---|---|
| `openBlocks` | slash | Opens the list of blocks at the cursor. |
| `openEmoji` | slash | Opens the emoji list at the cursor. |
| `openLink` | toolbar | Edits the link at the selection, or adds one. |
| `openImage` | media | Asks for an image and puts it at the cursor. |
| `openBlockMenu` `{ pos }` | blocks | Opens the menu for the block at `pos`, or at the cursor. |

## Shared UI (`core/ui`)

- `FloatingPanel`: props `open`, `anchor` (element, `{ getBoundingClientRect }`
  or a function returning either), `editor`, `placement`, `kind`
  (`menu`, `card`, `bar`), `role`, `label`, `testid`; emits `close` with
  `'escape'` or `'outside'`. Pressing on it does not take the editor's focus.
- `MenuList`: props `items` (`{ id, title, hint, icon, glyph, group, shortcut,
  active, danger, disabled }`), `label`, `emptyText`; emits `select`. Call
  `handleKey(event)` from whatever has the focus; true means it was used.
- `MenuIcon`, `formatShortcut('Mod-b')`, `isTouchDevice()`.
- `followEditor`: mixin; read `this.state` in computeds and it stays current.
- Classes: `rn-md-button` (`--primary`, `aria-pressed`), `rn-md-field`,
  `rn-md-divider`, `rn-md-icon`.

The editor is not reactive. Never put it, or a ProseMirror node, in `data`.
Node views: `VueNodeViewRenderer` from `@tiptap/vue-2` works; a plain DOM node
view is lighter and preferred when there is little to show.

## Testing

```
npx jest features/<name>
PORT=6130 WORKERS=1 npx playwright test features/<name> --project=chromium
node harness/server.js    then http://localhost:6123/?features=<name>&value=…
```

`testing/index.js` (Jest) and `testing/page.js` (Playwright) document their
helpers. Specs drive the keyboard and pointer, not commands. Cover the feature
inside `host=sheet` and `host=dialog` too when it has popups, and end specs with
`expectCalm()`.
