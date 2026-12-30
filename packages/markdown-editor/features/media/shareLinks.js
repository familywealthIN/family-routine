/**
 * Turns what a person has at hand, the address of a page or an embed code,
 * into something that can be embedded. Pure, and never the last word on what
 * is safe: every result has passed `allowedEmbedSrc`.
 */
import { allowedEmbedSrc, findIframes, isKnownSite } from './embeds';

const ID = '([\\w-]+)';
/** Google puts `/u/1` in the address of someone with several accounts. */
const ACCOUNT = '(?:/u/\\d+)?';

const match = (path, pattern) => new RegExp(`^${pattern}(?:/|$)`).exec(path);

/** `90`, `90s` and `1h2m3s` in seconds; 0 for anything else. */
function seconds(time) {
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time || '');
  if (!parts) return 0;
  const [hours, minutes, rest] = parts.slice(1).map(part => Number(part || 0));
  return hours * 3600 + minutes * 60 + rest;
}

/** `url` with those of `values` that are set as its query. */
function withQuery(url, values) {
  const query = new URLSearchParams();
  Object.keys(values).filter(name => values[name]).forEach(name => query.set(name, values[name]));
  return query.toString() ? `${url}?${query}` : url;
}

const inHash = (url, name) => new URLSearchParams(url.hash.slice(1)).get(name);

function youtube(url) {
  const { pathname, searchParams, hostname } = url;
  if (pathname.startsWith('/embed/')) {
    const host = hostname.endsWith('youtube-nocookie.com') ? 'www.youtube-nocookie.com' : 'www.youtube.com';
    return `https://${host}${pathname}${url.search}`;
  }
  const list = searchParams.get('list');
  if (pathname === '/playlist') {
    return list ? withQuery('https://www.youtube.com/embed/videoseries', { list }) : '';
  }
  const inPath = hostname === 'youtu.be' ? match(pathname, `/${ID}`) : match(pathname, `/(?:shorts|live|v)/${ID}`);
  const id = inPath ? inPath[1] : pathname === '/watch' && searchParams.get('v');
  if (!id || !/^[\w-]{11}$/.test(id)) return '';
  const time = searchParams.get('t') || searchParams.get('start') || inHash(url, 't');
  return withQuery(`https://www.youtube.com/embed/${id}`, { start: seconds(time), list });
}

function vimeo(url) {
  const { pathname, hash } = url;
  const time = /^#t=[\dhms]+$/.test(hash) ? hash : '';
  if (url.hostname === 'player.vimeo.com') return `https://player.vimeo.com${pathname}${url.search}${time}`;
  // An unlisted video carries a second code, without which it does not play.
  const found = match(pathname, '/(?:channels/[\\w-]+/|groups/[\\w-]+/videos/|(?:album|showcase)/\\d+/video/)?(\\d+)(?:/([\\da-f]{6,}))?');
  if (!found) return '';
  return withQuery(`https://player.vimeo.com/video/${found[1]}`, { h: found[2] || url.searchParams.get('h') }) + time;
}

function loom(url) {
  const found = match(url.pathname, `/(?:share|embed)/${ID}`);
  return found ? withQuery(`https://www.loom.com/embed/${found[1]}`, { t: url.searchParams.get('t') }) : '';
}

function googleDocs({ pathname, searchParams, hash }) {
  const base = 'https://docs.google.com';
  // "Publish to the web" gives addresses of its own, with their own endings.
  const published = match(pathname, `/(document|spreadsheets|presentation)${ACCOUNT}/d/e/${ID}`);
  if (published) {
    const [, kind, id] = published;
    const ending = {
      document: 'pub?embedded=true', spreadsheets: 'pubhtml?widget=true&headers=false', presentation: 'embed',
    }[kind];
    return `${base}/${kind}/d/e/${id}/${ending}`;
  }
  const form = match(pathname, `/forms${ACCOUNT}/d/e/${ID}/viewform`);
  if (form) return `${base}/forms/d/e/${form[1]}/viewform?embedded=true`;
  const file = match(pathname, `/(document|spreadsheets|presentation|drawings)${ACCOUNT}/d/${ID}`);
  if (!file) return '';
  const preview = withQuery(`${base}/${file[1]}/d/${file[2]}/preview`, { resourcekey: searchParams.get('resourcekey') });
  // The sheet of a workbook that was open.
  return preview + (file[1] === 'spreadsheets' && /^#gid=\d+$/.test(hash) ? hash : '');
}

function googleDrive({ pathname, searchParams }) {
  const base = 'https://drive.google.com';
  const id = searchParams.get('id');
  const resourcekey = searchParams.get('resourcekey');
  const folder = match(pathname, `(?:/drive)?${ACCOUNT}/folders/${ID}`)
    || (pathname === '/embeddedfolderview' && [null, id]);
  if (folder && folder[1]) return `${withQuery(`${base}/embeddedfolderview`, { id: folder[1], resourcekey })}#list`;
  const file = match(pathname, `/file${ACCOUNT}/d/${ID}`)
    || (/^\/(open|uc)$/.test(pathname) && /^[\w-]+$/.test(id || '') && [null, id]);
  return file ? withQuery(`${base}/file/d/${file[1]}/preview`, { resourcekey }) : '';
}

function googleCalendar(url) {
  if (url.pathname === '/calendar/embed') return `https://calendar.google.com/calendar/embed${url.search}`;
  try {
    // A shared calendar's address holds its name in base64.
    const src = atob(url.searchParams.get('cid') || '');
    return /^[^\s@]+@[^\s@]+$/.test(src) ? withQuery('https://calendar.google.com/calendar/embed', { src }) : '';
  } catch (error) {
    return '';
  }
}

function googleMaps(url) {
  // A map can only be embedded with the code Google makes for it.
  return url.pathname === '/maps/embed' ? `https://www.google.com/maps/embed${url.search}` : '';
}

function spotify({ pathname, searchParams }) {
  const found = match(pathname, `(?:/intl-[a-z-]+)?(?:/embed)?/(track|album|playlist|artist|episode|show)/${ID}`);
  return found
    ? withQuery(`https://open.spotify.com/embed/${found[1]}/${found[2]}`, { theme: searchParams.get('theme') })
    : '';
}

function figma(url) {
  if (url.pathname === '/embed') return `https://www.figma.com/embed${url.search}`;
  if (!match(url.pathname, `/(?:file|design|proto|board|slides|deck)/${ID}`)) return '';
  return withQuery('https://www.figma.com/embed', {
    embed_host: 'share', url: `https://www.figma.com${url.pathname}${url.search}`,
  });
}

function codepen({ pathname, search }) {
  const found = match(pathname, `/((?:team/)?${ID})/(pen|full|details|pres|embed(?:/preview)?)/${ID}`);
  if (!found) return '';
  const options = found[3].startsWith('embed') && search ? search : '?default-tab=result';
  return `https://codepen.io/${found[1]}/embed/${found[4]}${options}`;
}

const calculator = url => `https://calculator.familywealth.in${url.pathname}${url.search}${url.hash}`;

const SITES = {
  'youtube.com': youtube,
  'www.youtube.com': youtube,
  'm.youtube.com': youtube,
  'music.youtube.com': youtube,
  'youtube-nocookie.com': youtube,
  'www.youtube-nocookie.com': youtube,
  'youtu.be': youtube,
  'vimeo.com': vimeo,
  'www.vimeo.com': vimeo,
  'player.vimeo.com': vimeo,
  'loom.com': loom,
  'www.loom.com': loom,
  'docs.google.com': googleDocs,
  'drive.google.com': googleDrive,
  'calendar.google.com': googleCalendar,
  'www.google.com': googleMaps,
  'open.spotify.com': spotify,
  'figma.com': figma,
  'www.figma.com': figma,
  'codepen.io': codepen,
  'calculator.familywealth.in': calculator,
};

/**
 * The height that suits what is at an embed address, or 0 for the shape of a
 * video. A document squeezed into that on a phone would show two lines.
 */
function heightFor(src) {
  const { hostname, pathname } = new URL(src);
  if (hostname === 'open.spotify.com') return /\/(track|episode)\//.test(pathname) ? 152 : 352;
  if (hostname === 'docs.google.com') return /^\/(document|spreadsheets|forms)\//.test(pathname) ? 480 : 0;
  if (hostname === 'drive.google.com') return 400;
  if (hostname === 'calendar.google.com') return 480;
  return isKnownSite(src) ? 0 : 480;
}

/** An address as a `URL`, with `https` for no scheme or an old one; or null. */
function readAddress(text) {
  const address = text.replace(/&amp;/g, '&').replace(/^(?:http:)?\/\//i, 'https://');
  if (!address || /\s/.test(address)) return null;
  try {
    const url = new URL(/^https:\/\//i.test(address) ? address : `https://${address}`);
    return url.username || url.password ? null : url;
  } catch (error) {
    return null;
  }
}

const siteOf = url => Object.prototype.hasOwnProperty.call(SITES, url.hostname) && SITES[url.hostname];

/** The embed address for the address of a page on a site we know, or ''. */
export function toEmbedSrc(address) {
  const url = readAddress(String(address || '').trim());
  const site = url && !url.port && siteOf(url);
  return site ? allowedEmbedSrc(site(url)) : '';
}

const MAPS = /^(https?:)?\/\/((www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|goo\.gl\/maps|maps\.app\.goo\.gl)/i;

/**
 * The address of any other page, as it is, or ''. Whether its site lets it be
 * shown in a frame only turns out when it loads, and a page is not told.
 */
function otherPage(address) {
  const url = readAddress(String(address || '').trim());
  return url && !siteOf(url) && !MAPS.test(url.href) ? allowedEmbedSrc(url.href) : '';
}

/**
 * The embeds in a pasted embed code: `[{ src, title, width, height }]`, or
 * null when `text` is not one, or asks for anything that may not be shown.
 * Sites wrap their frame in boxes, scripts and a line of credit; those go.
 */
export function readEmbedCode(text) {
  const code = String(text || '').trim();
  if (!/^<(iframe|div|figure|p|blockquote|center)\b[^]*>$/i.test(code)) return null;
  const embeds = findIframes(code).map(({
    src, rawSrc, title, width, height,
  }) => ({
    // Old codes still say `http:` or `//`.
    src: src || allowedEmbedSrc(rawSrc.replace(/^(?:http:)?\/\//i, 'https://')), title, width, height,
  }));
  return embeds.length && embeds.every(({ src }) => src) ? embeds : null;
}

/** What to embed for an address or an embed code, or null. */
export function toEmbed(text) {
  const code = readEmbedCode(text);
  if (code) return code[0];
  const src = toEmbedSrc(text) || otherPage(text);
  return src ? {
    src, title: '', width: 0, height: heightFor(src),
  } : null;
}

/** What `toEmbed` found as the attributes of an embed that has no code yet. */
export const embedAttributes = ({
  src, title, width, height,
}) => ({
  src, title: title || null, width: width || null, height: height || null, source: null,
});

/**
 * The page to open for an embed. Some sites show an error when what they made
 * for a frame is opened on its own.
 */
export function pageAddress(src) {
  const url = new URL(src);
  const { hostname, pathname, searchParams } = url;
  const id = (pathname.match(/^\/(?:embed|video)\/([\w-]+)/) || [])[1];
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(hostname) && id) {
    const list = searchParams.get('list');
    if (id === 'videoseries') return list ? withQuery('https://www.youtube.com/playlist', { list }) : src;
    return withQuery('https://www.youtube.com/watch', { v: id, t: searchParams.get('start'), list });
  }
  if (hostname === 'player.vimeo.com' && id) {
    return `https://vimeo.com/${[id, searchParams.get('h')].filter(Boolean).join('/')}${url.hash}`;
  }
  if (hostname === 'www.loom.com' && id) return `https://www.loom.com/share/${id}`;
  if (hostname === 'open.spotify.com') return `https://open.spotify.com${pathname.replace(/^\/embed/, '')}`;
  if (hostname === 'www.figma.com' && /^https:\/\/www\.figma\.com\//.test(searchParams.get('url') || '')) {
    return searchParams.get('url');
  }
  return src;
}

/** Why `toEmbed` found nothing in `text`, for the person who typed it. */
export function whyNoEmbed(text) {
  const typed = String(text || '').trim();
  if (!typed) return 'Paste a link or an embed code first.';
  if (MAPS.test(typed)) return 'For a map, choose Share, then "Embed a map" in Google Maps, and paste that code.';
  if (/^</.test(typed)) return 'There is no page that can be shown in this embed code.';
  return readAddress(typed) && /\./.test(typed)
    ? 'This link cannot be embedded.' : 'This does not look like a link.';
}
