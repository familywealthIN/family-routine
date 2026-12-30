/**
 * Block kinds: what the slash menu inserts, the block menu and toolbars turn
 * blocks into, and the shortcuts apply. Features add their own; see `blocks`
 * in features/README.md.
 */
import { Extension } from '@tiptap/core';

const heading = (level, hint) => ({
  id: `heading${level}`,
  title: `Heading ${level}`,
  hint,
  glyph: `H${level}`,
  keywords: ['title', 'header', `h${level}`],
  markdown: '#'.repeat(level),
  shortcut: `Mod-Alt-${level}`,
  order: 10 + level,
  turnInto: true,
  matches: node => node.type.name === 'heading' && node.attrs.level === level,
  command: chain => chain.setNode('heading', { level }),
});

export const coreBlocks = [
  {
    id: 'text',
    title: 'Text',
    hint: 'Plain writing',
    icon: 'notes',
    keywords: ['paragraph', 'plain', 'body'],
    shortcut: 'Mod-Alt-0',
    order: 10,
    turnInto: true,
    matches: node => node.type.name === 'paragraph',
    command: chain => chain,
  },
  heading(1, 'Large section title'),
  heading(2, 'Medium section title'),
  heading(3, 'Small section title'),
  {
    id: 'quote',
    title: 'Quote',
    hint: 'Set words apart',
    icon: 'format_quote',
    keywords: ['blockquote', 'citation'],
    markdown: '>',
    shortcut: 'Mod-Shift-b',
    order: 50,
    turnInto: true,
    matches: node => node.type.name === 'blockquote',
    command: chain => chain.wrapIn('blockquote'),
  },
  {
    id: 'divider',
    title: 'Divider',
    hint: 'A line between parts',
    icon: 'horizontal_rule',
    keywords: ['line', 'rule', 'separator', 'hr'],
    markdown: '---',
    order: 60,
    command: chain => chain.setHorizontalRule(),
  },
];

const isItem = node => /^(list|task)Item$/.test(node.type.name);

/** The block kind a textblock counts as: a to-do, not the paragraph in it. */
export function blockAt($pos, blocks) {
  if (!$pos.depth) return null;
  const find = (node, parent) => blocks.find(block => block.matches && block.matches(node, parent));
  const wrapper = $pos.depth > 1 ? $pos.node(-1) : null;
  if ($pos.parent.type.name === 'paragraph' && wrapper
    && ($pos.index(-1) === 0 || wrapper.type.name === 'blockquote')) {
    const found = find(wrapper, $pos.depth > 2 ? $pos.node(-2) : null);
    if (found) return found;
  }
  return find($pos.parent, wrapper) || null;
}

/** False in code and in table cells, which cannot hold other blocks. */
export function canHoldBlocks($pos) {
  if ($pos.parent.type.spec.code) return false;
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (/cell/.test($pos.node(depth).type.spec.tableRole || '')) return false;
  }
  return true;
}

/** A new empty block after the current one, or the current one if it is empty. */
const continueBelow = chain => chain.command(({ tr, state, commands }) => {
  const { $from } = tr.selection;
  if (!$from.parent.isTextblock) return true;
  // Nothing but text fits in the title of a toggle, not even a divider.
  if (!$from.parent.childCount) {
    return $from.parent.type.isInGroup('block') || commands.toText({ inside: true });
  }
  commands.setTextSelection($from.end());
  if ($from.depth > 1 && isItem($from.node(-1)) && $from.index(-1) === 0) {
    return commands.splitListItem($from.node(-1).type.name);
  }
  const after = $from.after();
  tr.insert(after, state.schema.nodes.paragraph.create());
  return commands.setTextSelection(after + 1);
});

/** Turns the selected blocks into `block`. One undo step. */
export function turnInto(editor, block) {
  const { $from, $to } = editor.state.selection;
  const current = $from.sameParent($to) && blockAt($from, editor.features.blocks);
  // Making it again would take it apart first, and a toggle loses its body.
  if (current && current.id === block.id) return editor.commands.focus();
  return block.command(editor.chain().focus().toText(), editor).scrollIntoView().run();
}

/**
 * Inserts `block` at the cursor, first removing `range` (the text of the
 * command that asked for it). A line that still has text is kept and the
 * block goes below it. One undo step.
 */
export function insertBlock(editor, block, { range = null } = {}) {
  let chain = editor.chain().focus();
  if (range) chain = chain.deleteRange(range);
  chain = continueBelow(chain);
  if (block.turnInto) chain = chain.toText({ inside: true });
  return block.command(chain, editor).scrollIntoView().run();
}

/** Binds each block's `shortcut`. Pressing it again goes back to text. */
export const blockShortcuts = blocks => Extension.create({
  name: 'blockShortcuts',
  priority: 1100,
  addKeyboardShortcuts() {
    const { editor } = this;
    return blocks.filter(block => block.shortcut).reduce((keys, block) => ({
      ...keys,
      [block.shortcut]: () => {
        const { $from } = editor.state.selection;
        if (!canHoldBlocks($from) && !(block.matches && block.matches($from.parent))) return false;
        if (!block.turnInto) return insertBlock(editor, block);
        const current = blockAt($from, blocks);
        const text = blocks.find(({ id }) => id === 'text');
        return turnInto(editor, current && current.id === block.id ? text : block);
      },
    }), {});
  },
});
