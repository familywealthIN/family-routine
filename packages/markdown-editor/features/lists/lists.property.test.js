/**
 * Many generated lists instead of a few chosen ones. The numbers come from a
 * seed, so a failure is the same every time and names the seed it came from.
 */
import { openEditor, renderView, rewrite } from '../../testing';
import lists from './index';
import listsView from './view';

const features = [lists];

function randomFrom(seed) {
  let state = seed * 7919;
  const next = () => {
    state = (state + 0x6D2B79F5) | 0; // eslint-disable-line no-bitwise
    let t = Math.imul(state ^ (state >>> 15), 1 | state); // eslint-disable-line no-bitwise
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; // eslint-disable-line no-bitwise
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // eslint-disable-line no-bitwise
  };
  return {
    chance: share => next() < share,
    below: count => Math.floor(next() * count),
    pick: values => values[Math.floor(next() * values.length)],
  };
}

// jsdom only reports what a key handler throws.
let thrown = null;
const onError = (event) => { thrown = event.error; };
beforeEach(() => { thrown = null; });
beforeAll(() => window.addEventListener('error', onError));
afterAll(() => window.removeEventListener('error', onError));

const seeds = count => Array.from({ length: count }, (unused, i) => i + 1);

/**
 * A list in the many ways people and programs write them. Without code, which
 * is a feature of its own: lists.spec.js has both.
 */
function writeList(random, depth = 0) {
  const isNumbered = random.chance(.3);
  const marker = isNumbered ? random.pick(['.', ')']) : random.pick(['-', '*', '+']);
  const start = random.pick([1, 1, 1, 0, 3, 9, 98]);
  const isLoose = random.chance(.25);
  const space = ' '.repeat(random.pick([1, 1, 1, 2, 3]));
  const lines = [];
  for (let i = 0; i <= random.below(4); i += 1) {
    if (i && (isLoose || random.chance(.05))) lines.push('');
    const sign = isNumbered ? `${start + i}${marker}` : marker;
    const box = random.chance(isNumbered ? .05 : .4) ? random.pick(['[ ] ', '[x] ', '[X] ']) : '';
    const text = random.pick([
      'a', 'two words', '**bold** and `code`', '[ ] again', '\\[x] literal', '\\- dash', '[link](https://a.b)',
      '# title', '> quote', '', '1\\. one', 'a * b', '- inner', 'x  \ny', 'l1\nl2',
    ]);
    const blocks = [`${box}${text}`.trim().split('\n')];
    for (let n = random.pick([0, 0, 0, 1, 1, 2]); n > 0; n -= 1) {
      const block = depth < 3 && random.chance(.6) ? writeList(random, depth + 1) : random.pick([
        ['more text'], ['> quoted', '> - [ ] twice'], ['## sub'], ['***'],
      ]);
      if (random.chance(.5) || !blocks[0][0]) blocks.push(['']);
      blocks.push(block);
    }
    const indent = ' '.repeat(sign.length + space.length);
    const [[first, ...rest], ...others] = blocks;
    lines.push(first ? `${sign}${space}${first}` : sign);
    [rest, ...others].forEach(block => block.forEach(line => lines.push(line && `${indent}${line}`)));
  }
  return lines;
}

const writeNote = (random) => {
  const list = writeList(random).join('\n');
  return random.chance(.5) ? list : `Before\n\n${list}\n\nAfter`;
};

/** The view's HTML, without the numbers of the source lines. */
const seen = markdown => renderView(markdown, [listsView]).replace(/ data-line="\d+"/g, '');

const TEXTS = [
  'a', 'Buy milk', '[ ] no box', '[x] no box', '- no list', '1. no list', '+', '===', '# no title', '> no quote',
  '*', '_x_', 'a|b', '  ', '---', '[ ]', '1)', '~~~', '&amp;', ':', '\\',
];

/** A document that only an editor could have made. */
function makeList(random, depth = 0) {
  const type = random.pick(['bulletList', 'orderedList', 'taskList']);
  const isTodo = type === 'taskList';
  const paragraph = () => {
    const lines = Array.from({ length: random.pick([0, 1, 1, 1, 1, 2]) }, () => random.pick(TEXTS).trim() || 'b');
    return {
      type: 'paragraph',
      content: lines.reduce((nodes, text) => nodes.concat(
        nodes.length ? { type: 'hardBreak' } : [], { type: 'text', text },
      ), []),
    };
  };
  const block = () => {
    if (depth < 3 && random.chance(.6)) return makeList(random, depth + 1);
    return random.pick([
      paragraph,
      () => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'sub' }] }),
      () => ({ type: 'blockquote', content: [paragraph()].concat(depth < 3 ? makeList(random, 3) : []) }),
      () => ({ type: 'horizontalRule' }),
    ])();
  };
  const items = Array.from({ length: 1 + random.below(3) }, () => ({
    type: isTodo ? 'taskItem' : 'listItem',
    ...(isTodo ? { attrs: { checked: random.chance(.5) } } : {}),
    // A to-do always starts with its text.
    content: [isTodo || random.chance(.85) ? paragraph() : block()]
      .concat(Array.from({ length: random.pick([0, 0, 1, 1, 2]) }, block)),
  }));
  return {
    type, content: items, ...(type === 'orderedList' ? { attrs: { start: random.pick([1, 1, 0, 7, 99]) } } : {}),
  };
}

/** The document without the blank lines markdown cannot hold. */
function comparable(doc) {
  const isBlank = node => node.type === 'paragraph' && !node.content;
  const clean = (node) => {
    if (!node.content) return node;
    const content = node.content.map(clean);
    const isItem = /Item$/.test(node.type);
    // Not at the end of a block or a note, nor before anything else in it. A
    // to-do does have its first line, even with nothing in it.
    while (content.length > (isItem ? 1 : 0) && isBlank(content[content.length - 1])) content.pop();
    while (/^(listItem|blockquote)$/.test(node.type) && content.length > 1 && isBlank(content[0])) content.shift();
    // An item that opens with a list gets a line above it.
    if (node.type === 'listItem' && /List$/.test(content[0].type)) content.unshift({ type: 'paragraph' });
    return { ...node, content };
  };
  return doc.type.schema.nodeFromJSON(clean(doc.toJSON())).toString();
}

/** The document `markdown` opens as. */
function open(markdown) {
  const { editor, destroy } = openEditor(markdown, features);
  const { doc } = editor.state;
  destroy();
  return doc;
}

describe('any list', () => {
  it.each(seeds(50))('written by people reads the same after a rewrite (seed %i)', (seed) => {
    const note = writeNote(randomFrom(seed));
    const rewritten = rewrite(note, features);
    expect({ note, html: seen(rewritten) }).toEqual({ note, html: seen(note) });
    expect(rewrite(rewritten, features)).toBe(rewritten);
  });

  it.each(seeds(30))('stays as it is while text elsewhere is edited (seed %i)', (seed) => {
    const note = `First\n\n${writeList(randomFrom(seed)).join('\n')}\n\nLast`;
    const { editor, type, destroy } = openEditor(note, features);
    editor.commands.setTextSelection(1);
    type('! ');
    expect(editor.markdown.get()).toBe(`! ${note}`);
    destroy();
  });

  it.each(seeds(50))('made in the editor is read back as it was (seed %i)', (seed) => {
    const random = randomFrom(seed);
    const { editor, destroy } = openEditor('', features);
    const content = [makeList(random), makeList(random), makeList(random)];
    const doc = editor.schema.nodeFromJSON({ type: 'doc', content });
    doc.check();
    const markdown = editor.markdown.serialize(doc);
    destroy();
    expect({ markdown, doc: comparable(open(markdown)) }).toEqual({ markdown, doc: comparable(doc) });
  });
});

describe('any small list', () => {
  const LETTERS = ['a', 'b', 'c', 'd'];
  const KINDS = ['-', '1.', '- [ ]'];

  /** Every way to nest four items: the level of each. */
  const nestings = (levels = []) => {
    if (levels.length === LETTERS.length) return [levels];
    const deepest = levels.length ? levels[levels.length - 1] + 1 : 0;
    return Array.from({ length: deepest + 1 }, (unused, level) => nestings(levels.concat(level)))
      .reduce((all, some) => all.concat(some), []);
  };

  const levelsOf = (doc) => {
    const levels = [];
    doc.descendants((node, pos) => {
      if (node.isText) levels.push(`${node.text}${(doc.resolve(pos).depth - 3) / 2}`);
    });
    return levels.join(' ');
  };

  // The kinds go by level, and `mixed` changes some within a level too.
  const noteOf = (levels, mixed) => levels
    .map((level, i) => {
      const kind = KINDS[(level + (mixed && i % 3 === 0 ? 1 : 0)) % KINDS.length];
      return `${'   '.repeat(level)}${kind} ${LETTERS[i]}`;
    })
    .join('\n');

  /** The item that `i` is directly inside of, or -1. */
  const parentOf = (levels, i) => levels.slice(0, i).lastIndexOf(levels[i] - 1);

  /** The outermost selected item that `i` is, or is inside of. Or -1. */
  const selectedAround = (levels, i, from, to) => {
    let around = -1;
    for (let at = i; at >= 0; at = parentOf(levels, at)) if (at >= from && at <= to) around = at;
    return around;
  };

  /** The levels a person would expect after Tab or Shift-Tab. */
  const expected = {
    Tab(levels, from, to) {
      const around = levels.map((level, i) => selectedAround(levels, i, from, to));
      const isFirst = i => !levels.slice(parentOf(levels, i) + 1, i).includes(levels[i]);
      const hasRoom = !around.some(i => i >= 0 && isFirst(i));
      return levels.map((level, i) => (hasRoom && around[i] >= 0 ? level + 1 : level));
    },
    'Shift-Tab': (levels, from, to) => levels.map((level, i) => {
      const around = selectedAround(levels, i, from, to);
      return around >= 0 && levels[around] > 0 ? level - 1 : level;
    }),
  };

  it.each([[false], [true]])('moves the selected items one level, and no others (mixed: %s)', (mixed) => {
    nestings().forEach((levels) => {
      const note = noteOf(levels, mixed);
      const { editor, press, destroy } = openEditor(note, features);
      const starts = [];
      editor.state.doc.descendants((node, pos) => { if (node.isText) starts.push(pos); });
      LETTERS.forEach((first, from) => LETTERS.slice(from).forEach((last, count) => {
        Object.keys(expected).forEach((key) => {
          const to = from + count;
          editor.commands.setTextSelection({ from: starts[from], to: starts[to] + 1 });
          press('Tab', { shiftKey: key === 'Shift-Tab' });
          editor.state.doc.check();
          const what = `${key} on ${first} to ${last} in\n${note}`;
          const wanted = expected[key](levels, from, to);
          expect({ what, thrown, levels: levelsOf(editor.state.doc) }).toEqual({
            what, thrown: null, levels: LETTERS.map((letter, i) => `${letter}${wanted[i]}`).join(' '),
          });
          if (wanted.join() !== levels.join()) editor.commands.undo();
        });
      }));
      destroy();
    });
  }, 30000);
});

describe('any keys', () => {
  /** A note without code, which has keys of its own: its spaces can make some. */
  const noteWithoutCode = (random) => {
    let note;
    do note = writeNote(random); while (/rawBlock/.test(open(note)));
    return note;
  };
  const STRUCTURAL = [['Tab'], ['Tab', { shiftKey: true }], ['Enter', { ctrlKey: true }]];
  const KEYS = STRUCTURAL.concat([['Enter'], ['Enter'], ['Backspace'], ['Delete']]);
  const lettersOf = doc => doc.textBetween(0, doc.content.size, '', '');

  it.each(seeds(20))('keep the text, a valid note, and undo (seed %i)', (seed) => {
    const random = randomFrom(seed);
    const { editor, press, destroy } = openEditor(noteWithoutCode(random), features);
    const opened = editor.state.doc;
    for (let step = 0; step < 12; step += 1) {
      const lines = [];
      editor.state.doc.descendants((node, pos) => { if (node.isTextblock) lines.push([pos + 1, node]); });
      const at = () => {
        const [start, node] = random.pick(lines);
        return start + random.pick([0, node.content.size]);
      };
      const from = at();
      const key = random.pick(KEYS);
      const isStructural = STRUCTURAL.includes(key);
      const to = isStructural && random.chance(.4) ? at() : from;
      editor.commands.setTextSelection({ from: Math.min(from, to), to: Math.max(from, to) });

      const before = editor.state.doc;
      press(...key);
      const { doc } = editor.state;
      doc.check();
      const what = `${key[0]} at ${from}-${to} in ${before}`;
      expect({ what, thrown }).toEqual({ what, thrown: null });
      expect({ what, text: lettersOf(doc) }).toEqual({ what, text: lettersOf(before) });

      const markdown = editor.markdown.get();
      expect({ what, markdown, doc: comparable(open(markdown)) })
        .toEqual({ what, markdown, doc: comparable(doc) });
    }
    while (editor.can().undo()) editor.commands.undo();
    expect(comparable(editor.state.doc)).toBe(comparable(opened));
    destroy();
  });
});
