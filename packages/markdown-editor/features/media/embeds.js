/**
 * Iframe embeds inside user-written markdown (a goal item's contribution).
 *
 * The markdown itself is rendered with HTML OFF: a contribution is user text,
 * and letting it inject markup would make every goal item a stored-XSS vector.
 * An `<iframe>` is the one piece of HTML worth honouring, so it is lifted OUT
 * of the text here: only its `src` (plus title and size) survives, and only
 * when the src is an https address outside the app. The caller draws its own
 * sandboxed <iframe> from that — the tag's other attributes (srcdoc, onload,
 * sandbox overrides) are never rendered. Anything else stays in the text and
 * shows as the literal code.
 *
 * `frame-src` of the CSP in apps/web-app/public/index.html has to let these
 * frames load (packages/ui/utils/markdownEmbeds.test.js checks that).
 */

/**
 * The sites whose links we know how to embed: host -> path prefixes that are an
 * embed. Their other pages refuse to be shown in a frame.
 */
const EMBED_HOSTS = {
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

const embedPaths = ({ hostname }) => (
  Object.prototype.hasOwnProperty.call(EMBED_HOSTS, hostname) ? EMBED_HOSTS[hostname] : null
);

/** Whether `src`, from `allowedEmbedSrc`, is on one of the sites above. */
export const isKnownSite = src => !!embedPaths(new URL(src));

/**
 * The app itself. Its pages in a frame would share its origin, and with that
 * `allow-same-origin` and `allow-scripts` undo the sandbox.
 */
const isThisApp = ({ hostname }) => typeof window !== 'undefined' && hostname === window.location.hostname;

/** A name on the web: not `localhost`, and no bare number. */
const isPublic = ({ hostname }) => /\.[a-z][a-z\d-]*$/.test(hostname);

/** The src, normalised, when it is an https page that may be shown; '' otherwise. */
export function allowedEmbedSrc(raw) {
  if (!raw) return '';
  let url;
  try {
    url = new URL(decodeEntities(raw.trim()));
  } catch (e) {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password) return '';
  if (!isPublic(url) || isThisApp(url)) return '';
  const paths = embedPaths(url);
  return !paths || paths.some(path => url.pathname.startsWith(path)) ? url.toString() : '';
}

const toNumber = (value) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 && !/%/.test(value) ? n : 0;
};

/** A size in pixels from the attribute of that name, or else from the style. */
function readSize(attributes, name) {
  const [, inStyle] = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(\\d+)(?:\\.\\d+)?px`, 'i').exec(attributes.style || '') || [];
  return toNumber(attributes[name] || '') || toNumber(inStyle || '');
}

/**
 * Every iframe tag in `text`, allowed or not. `src` is '' for one that is
 * refused; `rawSrc` is what it asked for. Sizes are 0 unless in pixels.
 *
 * @returns {Array<{index:number, source:string, src:string, rawSrc:string, title:string, width:number, height:number}>}
 */
export function findIframes(text) {
  const found = [];
  String(text || '').replace(IFRAME_RE, (source, inTag, index) => {
    const attributes = readAttributes(inTag);
    const { src = '', title = '' } = attributes;
    found.push({
      index,
      source,
      src: allowedEmbedSrc(src),
      rawSrc: decodeEntities(src).trim(),
      title: decodeEntities(title).trim(),
      width: readSize(attributes, 'width'),
      height: readSize(attributes, 'height'),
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
