/**
 * A pasted link to something that can be embedded stays a link; this offers
 * the other way. The offer lasts until the next change, or until the cursor
 * leaves the link.
 */
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { insertMedia } from './actions';
import { embedAttributes, toEmbed } from './shareLinks';

const key = new PluginKey('embedOffer');

export const embedOffer = state => key.getState(state);

export const embedOfferPlugin = () => new Plugin({
  key,
  state: {
    init: () => null,
    apply(tr, before) {
      const offer = tr.getMeta(key);
      if (offer !== undefined) return offer;
      if (!before) return null;
      // Whatever follows by itself, such as the text becoming a link.
      if (tr.getMeta('appendedTransaction')) {
        return { from: tr.mapping.map(before.from, -1), to: tr.mapping.map(before.to) };
      }
      const { from, to } = tr.selection;
      return tr.docChanged || from < before.from || to > before.to ? null : before;
    },
  },
});

/** Marks the text from `from` to `to`, put there by `tr`, as embeddable. */
export const offerEmbed = (tr, from, to) => tr.setMeta(key, { from, to });

export function dismissOffer({ state, view }) {
  if (embedOffer(state)) view.dispatch(state.tr.setMeta(key, null).setMeta('addToHistory', false));
}

/** Makes the link an embed. One undo gives the link back. */
export function acceptOffer({ state, view, schema }) {
  const { from, to } = embedOffer(state);
  const embed = toEmbed(state.doc.textBetween(from, to));
  const tr = closeHistory(state.tr).delete(from, to);
  const at = insertMedia(tr, from, schema.nodes.embed.create(embedAttributes(embed)));
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)).setMeta(key, null).scrollIntoView());
  view.focus();
}
