import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { isTitle, makeToggle, titleEnd } from './structure';

export const ToggleCommands = Extension.create({
  name: 'toggleCommands',

  addCommands() {
    return {
      /** The selected paragraphs as a toggle, the first line as its title. */
      setToggle: () => ({ tr, dispatch }) => !dispatch || makeToggle(tr),

      /** Opens or closes the toggle at `pos`, as an undo step of its own. */
      openToggle: (pos, open) => ({ tr, dispatch }) => {
        const toggle = tr.doc.nodeAt(pos);
        if (!dispatch || toggle.attrs.open === open) return true;
        const { from, to } = tr.selection;
        const end = titleEnd(tr.doc, pos);
        const hides = place => place > end && place < pos + toggle.nodeSize;
        // Nobody is left typing in what they just closed.
        if (!open && (hides(from) || hides(to))) {
          tr.setSelection(TextSelection.create(tr.doc, end));
        }
        tr.setNodeAttribute(pos, 'open', open);
        closeHistory(tr);
        return true;
      },

      /** An empty line at the start of the toggle at `pos`, with the cursor. */
      fillToggle: pos => ({ tr, state, dispatch }) => {
        if (!dispatch) return true;
        const at = titleEnd(tr.doc, pos) + 1;
        tr.insert(at, state.schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, at + 1));
        return true;
      },

      /** Opens or closes the toggle whose title the cursor is in. */
      switchToggle: () => ({ tr, commands }) => {
        const { $from } = tr.selection;
        if (!isTitle($from.parent)) return false;
        return commands.openToggle($from.before(-1), !$from.node(-1).attrs.open);
      },
    };
  },
});
