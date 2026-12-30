/**
 * What the keys do inside a code block, as plain ProseMirror commands:
 * `(state, dispatch)`, returning false when the cursor is not in code.
 */
import { TextSelection } from '@tiptap/pm/state';

const INDENT = '  ';

const isCode = node => node.type.name === 'codeBlock';

/** The code block all of the selection is in, with where its text starts. */
export function codeAround({ selection }) {
  const { $from, $to } = selection;
  if (!isCode($from.parent) || !$from.sameParent($to)) return null;
  return { node: $from.parent, start: $from.start(), text: $from.parent.textContent };
}

/** The lines the selection touches: `{ from, text }`, `from` in the document. */
function selectedLines(state, { start, text }) {
  const { from, to, empty } = state.selection;
  const lines = [];
  let at = start;
  text.split('\n').forEach((line) => {
    const end = at + line.length;
    // A selection that stops at the start of a line does not mean that line.
    if (end >= from && (empty ? at <= to : at < to)) lines.push({ from: at, text: line });
    at = end + 1;
  });
  return lines;
}

/** Changes the start of each line and keeps the same text selected. */
function changeLines(state, dispatch, lines, change) {
  const { tr, selection, schema } = state;
  lines.forEach((line) => {
    const from = tr.mapping.map(line.from);
    const { remove = 0, add = '' } = change(line.text);
    if (remove) tr.delete(from, from + remove);
    if (add) tr.insert(from, schema.text(add));
  });
  if (!tr.docChanged || !dispatch) return;
  if (!selection.empty) {
    // The start stays in front of what was added there; the end moves along.
    const map = pos => tr.mapping.map(pos, pos === selection.from ? -1 : 1);
    tr.setSelection(TextSelection.create(tr.doc, map(selection.anchor), map(selection.head)));
  }
  dispatch(tr.scrollIntoView());
}

export function indent(state, dispatch) {
  const code = codeAround(state);
  if (!code) return false;
  if (state.selection.empty) {
    if (dispatch) dispatch(state.tr.insertText(INDENT).scrollIntoView());
    return true;
  }
  const lines = selectedLines(state, code);
  changeLines(state, dispatch, lines, text => (
    // Spaces on an empty line are only in the way.
    text || lines.length === 1 ? { add: INDENT } : {}
  ));
  return true;
}

export function outdent(state, dispatch) {
  const code = codeAround(state);
  if (!code) return false;
  changeLines(state, dispatch, selectedLines(state, code), text => (
    { remove: /^(?:\t| {0,2})/.exec(text)[0].length }
  ));
  return true;
}

/**
 * Goes to a new paragraph below the code the selection is in, or to the empty
 * one the editor keeps at the end of every note.
 */
function goBelow(tr) {
  const after = tr.selection.$head.after();
  const next = tr.doc.nodeAt(after);
  const isLast = !!next && after + next.nodeSize === tr.doc.content.size;
  if (!isLast || next.type.name !== 'paragraph' || next.childCount) {
    tr.insert(after, tr.doc.type.schema.nodes.paragraph.create());
  }
  return tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
}

export function leaveCode(state, dispatch) {
  if (!codeAround(state)) return false;
  if (dispatch) dispatch(goBelow(state.tr));
  return true;
}

/** A new line as far in as this one. On a second empty line it means "done". */
export function newLine(state, dispatch) {
  const code = codeAround(state);
  if (!code) return false;
  const { selection, tr } = state;
  const isAtEnd = selection.empty && selection.to === code.start + code.text.length;
  const blank = isAtEnd && /\n[ \t]*\n[ \t]*$/.exec(code.text);
  if (blank) {
    if (dispatch) dispatch(goBelow(tr.delete(selection.to - blank[0].length, selection.to)));
    return true;
  }
  if (dispatch) {
    const before = code.text.slice(0, selection.from - code.start);
    const [spaces] = /^[ \t]*/.exec(before.slice(before.lastIndexOf('\n') + 1));
    dispatch(tr.insertText(`\n${spaces}`).scrollIntoView());
  }
  return true;
}

/** Down from the end of the last thing in the note, to somewhere to write on. */
export function leaveBelow(state, dispatch) {
  const code = codeAround(state);
  const { $from, empty } = state.selection;
  if (!code || !empty || $from.pos !== $from.end()) return false;
  for (let depth = $from.depth - 1; depth >= 0; depth -= 1) {
    if ($from.indexAfter(depth) < $from.node(depth).childCount) return false;
  }
  return leaveCode(state, dispatch);
}

/** Up from the start of a note that opens with code: the only way above it. */
export function leaveAbove(state, dispatch) {
  const { $from, empty } = state.selection;
  if (!codeAround(state) || !empty || $from.pos !== 1) return false;
  if (dispatch) {
    const tr = state.tr.insert(0, state.schema.nodes.paragraph.create());
    dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView());
  }
  return true;
}

/** Backspace at the start: the lines become ordinary text, where they are. */
export function backToText(state, dispatch) {
  const { $from, empty } = state.selection;
  if (!codeAround(state) || !empty || $from.parentOffset) return false;
  const { paragraph } = state.schema.nodes;
  if (dispatch) dispatch(state.tr.setBlockType($from.pos, $from.pos, paragraph).scrollIntoView());
  return true;
}

/** All of the code; when it is selected already, the next key binding's turn. */
export function selectCode(state, dispatch) {
  const code = codeAround(state);
  if (!code || !code.text) return false;
  const { from, to } = state.selection;
  const end = code.start + code.text.length;
  if (from === code.start && to === end) return false;
  if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, code.start, end)));
  return true;
}

/** Neighbouring paragraphs in the selection, together: `[{ pos, node }]`. */
function paragraphRuns({ doc, selection }, codeBlock) {
  const runs = [];
  let end = null;
  selection.ranges.forEach(({ $from, $to }) => {
    doc.nodesBetween($from.pos, $to.pos, (node, pos, parent, index) => {
      if (!node.isTextblock) return true;
      if (node.type.name === 'paragraph' && parent.canReplaceWith(index, index + 1, codeBlock)) {
        if (pos !== end) runs.push([]);
        runs[runs.length - 1].push({ node, pos });
        end = pos + node.nodeSize;
      }
      return false;
    });
  });
  // The empty paragraph the editor keeps at the end of a note is not a line.
  const last = runs[runs.length - 1];
  if (last && last.length > 1 && end === doc.content.size
    && !last[last.length - 1].node.childCount) last.pop();
  return runs;
}

/**
 * The selected paragraphs as code, one line each and those side by side in one
 * block. `write(node)` is the markdown of something in the text that is not
 * text, such as a picture: code can only show that.
 */
export const toCode = write => ({ tr, state, dispatch }) => {
  const { codeBlock } = state.schema.nodes;
  const runs = paragraphRuns(tr, codeBlock);
  if (!dispatch) return runs.length > 0;
  runs.reverse().forEach((run) => {
    run.slice().reverse().forEach(({ node, pos }, i) => {
      const done = tr.steps.length;
      node.forEach((child, offset) => {
        if (child.isText || child.type.name === 'hardBreak') return;
        const from = tr.mapping.slice(done).map(pos + 1 + offset);
        tr.replaceWith(from, from + child.nodeSize, state.schema.text(write(child)));
      });
      tr.setBlockType(pos + 1, pos + 1, codeBlock);
      if (i === 0) return;
      const after = pos + tr.doc.nodeAt(pos).nodeSize;
      tr.insert(after + 1, state.schema.text('\n')).join(after);
    });
  });
  return true;
};
