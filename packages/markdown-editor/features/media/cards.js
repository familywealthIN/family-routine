/**
 * The cards with one field that add or change an image or embed.
 *
 * `read(text)` makes what was typed into `{ attributes }` for the node, or
 * `{ error }` for the person. With `picture`, that address is tried first.
 */
import { toPictureAddress } from './pictureAddress';
import { embedAttributes, toEmbed, whyNoEmbed } from './shareLinks';

function readPicture(text) {
  if (!text) return { error: 'Paste the address of a picture first.' };
  if (/^data:/i.test(text)) return { error: 'This is the picture itself. Paste its web address.' };
  const src = toPictureAddress(text);
  return src
    ? { attributes: { src }, picture: src }
    : { error: 'This does not look like a web address.' };
}

function readEmbed(text) {
  const embed = toEmbed(text);
  return embed ? { attributes: embedAttributes(embed) } : { error: whyNoEmbed(text) };
}

const pictureField = {
  node: 'image',
  field: 'Picture address',
  inputmode: 'url',
  placeholder: 'https://example.com/photo.jpg',
  read: readPicture,
};

const embedField = {
  node: 'embed',
  field: 'Link or embed code',
  inputmode: 'url',
  placeholder: 'Paste it here',
  hint: 'Works with YouTube, Vimeo, Loom, Spotify, Figma, CodePen, Google Docs, Drive, Calendar and Maps, '
    + 'and with any other page that its site lets others show.',
  read: readEmbed,
};

export const CARDS = {
  addImage: {
    ...pictureField, title: 'Add image', submit: 'Add image', upload: true,
  },
  changeImage: {
    ...pictureField, title: 'Change picture address', submit: 'Save', changes: 'src',
  },
  describeImage: {
    node: 'image',
    title: 'Alt text',
    field: 'Alt text',
    inputmode: 'text',
    placeholder: 'What the picture shows',
    hint: 'Read aloud by screen readers, and shown when the picture does not load.',
    submit: 'Save',
    changes: 'alt',
    read: text => ({ attributes: { alt: text.replace(/\s+/g, ' ') } }),
  },
  addEmbed: { ...embedField, title: 'Add embed', submit: 'Embed' },
  changeEmbed: {
    ...embedField, title: 'Change embed', submit: 'Save', changes: 'src',
  },
};
