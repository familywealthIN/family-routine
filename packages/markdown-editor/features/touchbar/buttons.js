/** What the bar offers for the editor's current state. */
import { blockAt, canHoldBlocks, turnInto } from '../../core/blocks';
import { marks } from '../../core/marks';

const FIRST_MARKS = ['bold', 'italic', 'strike', 'code'];
const MORE_MARKS = ['highlight', 'underline'];
/** Kinds with a button of their own, when some feature adds them. */
const LISTS = ['todo', 'bulletList'];

/** Whether anything answers `name`; without that, its button does nothing. */
const isAnswered = (editor, name) => ((editor.callbacks && editor.callbacks[name]) || []).length > 0;

/** The type of the list item the cursor is in, or null. */
function itemType($pos) {
  for (let { depth } = $pos; depth > 0; depth -= 1) {
    const { name } = $pos.node(depth).type;
    if (/^(list|task)Item$/.test(name)) return name;
  }
  return null;
}

/** A position in the first text of the selection; null if only a picture is selected. */
function firstText({ $from, from, to }) {
  if ($from.parent.isTextblock) return $from;
  let found = null;
  $from.doc.nodesBetween(from, to, (node, pos) => {
    if (!found && node.isTextblock) found = $from.doc.resolve(pos + 1);
    return !found;
  });
  return found;
}

/** Code can become other blocks, though none can go inside it. */
const canTurn = ($text, kind) => !!$text
  && (canHoldBlocks($text) || (!!kind && !!$text.parent.type.spec.code));

/** Whether there is text to format, rather than a place to write. */
export const hasSelectedText = ({ selection }) => !selection.empty && !!firstText(selection);

/** What the block can be turned into: the second row. */
export function blockChoices(editor, blocks) {
  const $text = firstText(editor.state.selection);
  const current = $text && blockAt($text, blocks);
  return blocks.filter(block => block.turnInto).map(block => ({
    id: block.id,
    title: block.title,
    icon: block.icon,
    glyph: block.glyph,
    pressed: !!current && current.id === block.id,
    // The same kind again would lose what it holds, such as a tick.
    run: () => (!!current && current.id === block.id) || turnInto(editor, block),
  }));
}

/**
 * Groups of `{ id, title, icon, glyph, pressed, expanded, disabled, run }`.
 * `pressed` is only there on buttons that are on or off.
 */
export function buttonGroups(editor, blocks, { choosing, toggleChoosing }) {
  const { selection, schema } = editor.state;
  const { $from } = selection;
  const $text = firstText(selection);
  const kind = $text && blockAt($text, blocks);
  const holdsBlocks = canHoldBlocks($from);
  const emits = (id, title, icon, event, disabled) => isAnswered(editor, event) && {
    id, title, icon, disabled, run: () => editor.emit(event),
  };

  const markButton = id => marks.filter(mark => mark.id === id).map(mark => ({
    id,
    title: mark.title,
    icon: mark.icon,
    pressed: mark.isActive(editor),
    disabled: !mark.canToggle(editor),
    run: () => mark.toggle(editor),
  }))[0];

  const listButton = id => blocks.filter(block => block.id === id && block.turnInto).map((block) => {
    const pressed = !!kind && kind.id === id;
    return {
      id,
      title: block.title,
      icon: block.icon,
      glyph: block.glyph,
      pressed,
      disabled: !canTurn($text, kind),
      run: () => turnInto(editor, pressed ? blocks.find(each => each.id === 'text') : block),
    };
  })[0];

  const item = $text && itemType($text);
  const nesting = (id, title, icon, command) => item && {
    id,
    title,
    icon,
    disabled: !editor.can()[command](item),
    run: () => editor.chain().focus()[command](item).run(),
  };
  const history = (id, title, icon) => ({
    id, title, icon, disabled: !editor.can()[id](), run: () => editor.chain().focus()[id]().run(),
  });

  const insert = [
    emits('add', 'Add a block', 'add', 'openBlocks', !holdsBlocks),
    blocks.some(block => block.turnInto) && {
      id: 'turnInto',
      title: kind ? `Turn into, now ${kind.title}` : 'Turn into',
      icon: kind ? kind.icon : 'notes',
      glyph: kind ? kind.glyph : '',
      expanded: choosing,
      disabled: !canTurn($text, kind),
      run: toggleChoosing,
    },
  ];
  const format = [
    ...FIRST_MARKS.map(markButton),
    emits('link', 'Link', 'link', 'openLink', !$from.parent.type.allowsMarkType(schema.marks.link)),
  ];
  const groups = [
    ...(hasSelectedText(editor.state) ? [format, insert] : [insert, format]),
    MORE_MARKS.map(markButton),
    LISTS.map(listButton),
    [
      nesting('outdent', 'Outdent', 'format_indent_decrease', 'liftListItem'),
      nesting('indent', 'Indent', 'format_indent_increase', 'sinkListItem'),
    ],
    [emits('image', 'Image', 'image', 'openImage', !holdsBlocks)],
    [history('undo', 'Undo', 'undo'), history('redo', 'Redo', 'redo')],
  ];
  return groups.map(group => group.filter(Boolean)).filter(group => group.length);
}
