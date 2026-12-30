/** Copy, cut, paste and drop of text. Files belong to the media feature. */
import { CopyText } from './copy';
import { PasteText, PasteLiterally } from './paste';

export default {
  name: 'clipboard',
  extensions: () => [CopyText, PasteText, PasteLiterally],
};
