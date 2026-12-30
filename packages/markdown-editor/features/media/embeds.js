/**
 * Iframe embeds inside user-written markdown (a goal item's contribution).
 *
 * The markdown itself is rendered with HTML OFF: a contribution is user text,
 * and letting it inject markup would make every goal item a stored-XSS vector.
 * An embed code pasted from YouTube, Google Docs, Loom… is the one piece of
 * HTML worth honouring, so it is lifted OUT of the text here: only its `src`
 * (plus width/height for the shape) survives, and only when the src is https
 * on a host below. The caller draws its own sandboxed <iframe> from that — the
 * pasted tag's other attributes (srcdoc, onload, sandbox overrides) are never
 * rendered. Anything else stays in the text and shows as the literal code.
 *
 * Every host here must also be in `frame-src` of the CSP in
 * apps/web-app/public/index.html (a test checks the two agree).
 */

/** host -> path prefixes that are an embed (not the whole site). */
export const EMBED_HOSTS = {
  'www.youtube.com': ['/embed/'],
  'www.youtube-nocookie.com': ['/embed/'],
  'player.vimeo.com': ['/video/'],
  'www.loom.com': ['/embed/'],
  'docs.google.com': ['/'],
  'drive.google.com': ['/file/', '/embeddedfolderview'],
  'calendar.google.com': ['/calendar/embed'],
  'www.google.com': ['/maps/embed'],
  'open.spotify.com': ['/embed/'],
  'www.figma.com': ['/embed'],
  'codepen.io': ['/'],
  'calculator.familywealth.in': ['/'],
};

const IFRAME_RE = /<iframe\b([^>]*)>(?:\s*<\/iframe\s*>)?/gi;
const ATTRIBUTE_RE = /([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

const ENTITIES = {
  amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>',
};

const decodeEntities = value => value.replace(/&(amp|quot|#39|lt|gt);/g, (all, name) => ENTITIES[name]);

const encodeEntities = value => value
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The attributes of a tag. The first of a name wins, as in a browser. */
function readAttributes(text) {
  const found = {};
  text.replace(ATTRIBUTE_RE, (all, name, double, single, bare) => {
    const key = name.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(found, key)) {
      found[key] = [double, single, bare].find(value => value !== undefined) || '';
    }
    return all;
  });
  return found;
}

/** The src, normalised, when it is an allowed https embed; '' otherwise. */
export function allowedEmbedSrc(raw) {
  if (!raw) return '';
  let url;
  try {
    url = new URL(decodeEntities(raw.trim()));
  } catch (e) {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password) return '';
  const prefixes = EMBED_HOSTS[url.hostname.toLowerCase()];
  if (!prefixes || !prefixes.some((p) => url.pathname.startsWith(p))) return '';
  return url.toString();
}

const toNumber = (value) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 && !/%/.test(value) ? n : 0;
};

/**
 * Every iframe tag in `text`, allowed or not. `src` is '' for one that is
 * refused; `rawSrc` is what it asked for. Sizes are 0 unless in pixels.
 *
 * @returns {Array<{index:number, source:string, src:string, rawSrc:string, title:string, width:number, height:number}>}
 */
export function findIframes(text) {
  const found = [];
  String(text || '').replace(IFRAME_RE, (source, attributes, index) => {
    const {
      src = '', title = '', width = '', height = '',
    } = readAttributes(attributes);
    found.push({
      index,
      source,
      src: allowedEmbedSrc(src),
      rawSrc: decodeEntities(src).trim(),
      title: decodeEntities(title).trim(),
      width: toNumber(width),
      height: toNumber(height),
    });
    return source;
  });
  return found;
}

/** The iframe tag that `findIframes` reads as these values. */
export function embedTag({
  src, title, width, height,
}) {
  const attributes = [`src="${encodeEntities(src)}"`];
  if (title) attributes.push(`title="${encodeEntities(title.replace(/\s+/g, ' '))}"`);
  if (width) attributes.push(`width="${width}"`);
  if (height) attributes.push(`height="${height}"`);
  return `<iframe ${attributes.join(' ')}></iframe>`;
}

/** What a frame is called when its code does not say. */
export const embedTitle = ({ src, title }) => title || new URL(src).hostname;

/**
 * Split markdown into text and embed segments, in order.
 *
 * @param {string} source
 * @returns {Array<{type:'markdown', text:string}|{type:'embed', src:string, title:string, height:number, ratio:number}>}
 *   `ratio` (height / width) is set when both sizes are pixels, so a 16:9
 *   video scales with the card; otherwise a pixel `height` (e.g. Spotify's
 *   152) is kept; with neither, the caller's default shape applies.
 */
export function splitEmbeds(source) {
  const text = typeof source === 'string' ? source : '';
  const segments = [];
  let last = 0;
  findIframes(text).filter(({ src }) => src).forEach((frame) => {
    const { index, width, height } = frame;
    if (index > last) segments.push({ type: 'markdown', text: text.slice(last, index) });
    segments.push({
      type: 'embed',
      src: frame.src,
      title: embedTitle(frame),
      height: !width && height ? height : 0,
      ratio: width && height ? height / width : 0,
    });
    last = index + frame.source.length;
  });
  if (last < text.length) segments.push({ type: 'markdown', text: text.slice(last) });
  return segments.filter((s) => s.type === 'embed' || s.text.trim());
}

export default splitEmbeds;
