/**
 * Pictures from files. A placeholder marks the spot while `uploadImage` runs;
 * it is no part of the document, so nothing half done is ever saved, and it
 * goes with the text around it.
 */
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { insertPictures, placeForPictures } from './actions';
import { toPictureAddress } from './pictureAddress';

const key = new PluginKey('pictureUploads');
let lastId = 0;

export const isPicture = file => /^image\//.test(file.type);

export const canUpload = context => !!context.canUploadImage && context.canUploadImage();

function placeholder(files) {
  return () => {
    const box = document.createElement('span');
    box.className = 'rn-md-upload';
    box.setAttribute('role', 'status');
    box.contentEditable = 'false';
    const spinner = document.createElement('span');
    spinner.className = 'rn-md-upload__spinner';
    const text = document.createElement('span');
    text.className = 'rn-md-upload__text';
    text.textContent = files.length > 1 ? `Uploading ${files.length} pictures` : `Uploading ${files[0].name || 'picture'}`;
    box.appendChild(spinner);
    box.appendChild(text);
    return box;
  };
}

export const uploadsPlugin = () => new Plugin({
  key,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, before) {
      const uploads = before.map(tr.mapping, tr.doc);
      const change = tr.getMeta(key);
      if (!change) return uploads;
      if (change.done) return uploads.remove(uploads.find(null, null, ({ id }) => id === change.done));
      const { id, pos, files } = change;
      return uploads.add(tr.doc, [Decoration.widget(pos, placeholder(files), { id, key: `upload-${id}`, side: 1 })]);
    },
  },
  props: { decorations: state => key.getState(state) },
});

/** Resolves to `{ src }`, or `{ failed }` with what to tell the person. */
function upload(context, file) {
  return Promise.resolve()
    .then(() => context.uploadImage(file))
    .then((address) => {
      const src = toPictureAddress(address);
      if (!src) throw new Error('');
      return { src };
    })
    .catch((error) => {
      const reason = error && error.message ? ` ${error.message}` : ' Try again in a moment.';
      return { failed: `${file.name || 'The picture'} could not be uploaded.${reason}` };
    });
}

/** Uploads `files` and puts the pictures at `pos`, in order. One undo step. */
export function uploadPictures(editor, context, files, pos) {
  lastId += 1;
  const id = lastId;
  const { state, view } = editor;
  view.dispatch(state.tr
    .setMeta(key, { id, files, pos: placeForPictures(state, pos) })
    .setMeta('addToHistory', false));
  return Promise.all(files.map(file => upload(context, file))).then((results) => {
    if (editor.isDestroyed) return;
    const [mark] = key.getState(editor.state).find(null, null, spec => spec.id === id);
    const pictures = results.filter(({ src }) => src);
    // Deleted meanwhile: then the picture is not wanted either.
    if (mark) {
      const tr = editor.state.tr.setMeta(key, { done: id });
      if (pictures.length) {
        const { image } = editor.schema.nodes;
        insertPictures(closeHistory(tr), mark.from, pictures.map(({ src }) => image.create({ src })));
      } else {
        tr.setMeta('addToHistory', false);
      }
      editor.view.dispatch(tr);
    }
    const failed = results.filter(result => result.failed);
    if (mark && failed.length) editor.emit('mediaNotice', { text: failed.map(result => result.failed).join('\n') });
  });
}

/** What to do with image files someone pasted, dropped or chose. */
export function addFiles(editor, context, files, pos) {
  const pictures = files.filter(isPicture);
  if (!pictures.length) {
    editor.emit('mediaNotice', { text: 'Only pictures can be added here.' });
  } else if (!canUpload(context)) {
    editor.emit('mediaNotice', { text: 'Pictures are added by their web address here.' });
  } else {
    uploadPictures(editor, context, pictures, pos);
  }
}
