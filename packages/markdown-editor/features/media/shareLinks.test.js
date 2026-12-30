import { allowedEmbedSrc } from './embeds';
import {
  embedAttributes, pageAddress, readEmbedCode, toEmbed, toEmbedSrc, whyNoEmbed,
} from './shareLinks';

const ID = 'dQw4w9WgXcQ';
const DOC = '1AbC-dEf_123';

describe('toEmbedSrc', () => {
  it.each([
    // YouTube
    [`https://www.youtube.com/watch?v=${ID}`, `https://www.youtube.com/embed/${ID}`],
    [`https://youtube.com/watch?feature=share&v=${ID}`, `https://www.youtube.com/embed/${ID}`],
    [`https://m.youtube.com/watch?v=${ID}&t=90`, `https://www.youtube.com/embed/${ID}?start=90`],
    [`https://music.youtube.com/watch?v=${ID}&si=abc`, `https://www.youtube.com/embed/${ID}`],
    [`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`, `https://www.youtube.com/embed/${ID}?start=3723`],
    [`https://www.youtube.com/watch?v=${ID}#t=1m5s`, `https://www.youtube.com/embed/${ID}?start=65`],
    [`https://www.youtube.com/watch?v=${ID}&list=PL123&index=4`, `https://www.youtube.com/embed/${ID}?list=PL123`],
    [`https://youtu.be/${ID}`, `https://www.youtube.com/embed/${ID}`],
    [`https://youtu.be/${ID}?si=xyz&t=42s`, `https://www.youtube.com/embed/${ID}?start=42`],
    [`https://www.youtube.com/shorts/${ID}?feature=share`, `https://www.youtube.com/embed/${ID}`],
    [`https://www.youtube.com/live/${ID}`, `https://www.youtube.com/embed/${ID}`],
    ['https://www.youtube.com/playlist?list=PL123', 'https://www.youtube.com/embed/videoseries?list=PL123'],
    [`https://www.youtube.com/embed/${ID}?start=5`, `https://www.youtube.com/embed/${ID}?start=5`],
    [`https://www.youtube-nocookie.com/embed/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`],
    // Vimeo
    ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871'],
    ['https://vimeo.com/76979871/8272103f6e', 'https://player.vimeo.com/video/76979871?h=8272103f6e'],
    ['https://vimeo.com/76979871?h=8272103f6e#t=30s', 'https://player.vimeo.com/video/76979871?h=8272103f6e#t=30s'],
    ['https://vimeo.com/channels/staffpicks/76979871', 'https://player.vimeo.com/video/76979871'],
    ['https://player.vimeo.com/video/76979871?h=1a2b3c', 'https://player.vimeo.com/video/76979871?h=1a2b3c'],
    // Loom
    ['https://www.loom.com/share/0a1b2c3d4e?sid=9', 'https://www.loom.com/embed/0a1b2c3d4e'],
    ['https://loom.com/share/0a1b2c3d4e?t=12', 'https://www.loom.com/embed/0a1b2c3d4e?t=12'],
    // Google
    [`https://docs.google.com/document/d/${DOC}/edit?usp=sharing`, `https://docs.google.com/document/d/${DOC}/preview`],
    [`https://docs.google.com/document/u/1/d/${DOC}/edit`, `https://docs.google.com/document/d/${DOC}/preview`],
    [`https://docs.google.com/spreadsheets/d/${DOC}/edit#gid=12`, `https://docs.google.com/spreadsheets/d/${DOC}/preview#gid=12`],
    [`https://docs.google.com/presentation/d/${DOC}/edit#slide=id.p`, `https://docs.google.com/presentation/d/${DOC}/preview`],
    [`https://docs.google.com/document/d/e/2PACX-${DOC}/pub`, `https://docs.google.com/document/d/e/2PACX-${DOC}/pub?embedded=true`],
    [`https://docs.google.com/presentation/d/e/2PACX-${DOC}/pub?start=false`, `https://docs.google.com/presentation/d/e/2PACX-${DOC}/embed`],
    [`https://docs.google.com/forms/d/e/1FAIp${DOC}/viewform?usp=sf_link`, `https://docs.google.com/forms/d/e/1FAIp${DOC}/viewform?embedded=true`],
    [`https://drive.google.com/file/d/${DOC}/view?usp=sharing`, `https://drive.google.com/file/d/${DOC}/preview`],
    [`https://drive.google.com/file/d/${DOC}/view?resourcekey=0-ab`, `https://drive.google.com/file/d/${DOC}/preview?resourcekey=0-ab`],
    [`https://drive.google.com/open?id=${DOC}`, `https://drive.google.com/file/d/${DOC}/preview`],
    [`https://drive.google.com/drive/u/0/folders/${DOC}?usp=sharing`, `https://drive.google.com/embeddedfolderview?id=${DOC}#list`],
    ['https://calendar.google.com/calendar/embed?src=a%40b.com&ctz=UTC', 'https://calendar.google.com/calendar/embed?src=a%40b.com&ctz=UTC'],
    [`https://calendar.google.com/calendar/u/0?cid=${btoa('a@b.com')}`, 'https://calendar.google.com/calendar/embed?src=a%40b.com'],
    ['https://www.google.com/maps/embed?pb=!1m18', 'https://www.google.com/maps/embed?pb=!1m18'],
    // Spotify
    ['https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=1', 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC'],
    ['https://open.spotify.com/intl-de/album/4uLU6hMC', 'https://open.spotify.com/embed/album/4uLU6hMC'],
    ['https://open.spotify.com/playlist/37i9dQZF1DX', 'https://open.spotify.com/embed/playlist/37i9dQZF1DX'],
    // Figma, CodePen, the family calculator
    ['https://www.figma.com/design/AbC123/My-file?node-id=1-2',
      'https://www.figma.com/embed?embed_host=share&url=https%3A%2F%2Fwww.figma.com%2Fdesign%2FAbC123%2FMy-file%3Fnode-id%3D1-2'],
    ['https://codepen.io/someone/pen/abcDEF', 'https://codepen.io/someone/embed/abcDEF?default-tab=result'],
    ['https://codepen.io/team/someone/full/abcDEF', 'https://codepen.io/team/someone/embed/abcDEF?default-tab=result'],
    ['https://calculator.familywealth.in/sip?a=1#b', 'https://calculator.familywealth.in/sip?a=1#b'],
  ])('%s', (address, src) => {
    expect(toEmbedSrc(address)).toBe(src);
    // Embedding is idempotent: what the form shows can be saved again.
    expect(toEmbedSrc(src)).toBe(src);
    expect(allowedEmbedSrc(src)).toBe(src);
  });

  it.each([
    ['spaces around it', `  https://youtu.be/${ID}\n`],
    ['no scheme', `youtu.be/${ID}`],
    ['http', `http://youtu.be/${ID}`],
    ['no protocol', `//youtu.be/${ID}`],
    ['capitals', `HTTPS://YouTu.Be/${ID}`],
    ['an entity', `https://www.youtube.com/watch?a=1&amp;v=${ID}`],
  ])('copes with %s', (label, address) => {
    expect(toEmbedSrc(address)).toBe(`https://www.youtube.com/embed/${ID}`);
  });

  it.each([
    ['nothing', ''],
    ['no text', undefined],
    ['words', 'watch this'],
    ['a sentence with a link', `see https://youtu.be/${ID}`],
    ['this computer', 'https://localhost:8080/home'],
    ['a bare number', 'https://192.168.1.1/'],
    ['a bare number in one piece', 'https://3232235777/'],
    ['an IPv6 address', 'https://[::1]/'],
    ['a host named by its credentials', `https://www.youtube.com@evil.example/watch?v=${ID}`],
    ['credentials', `https://me:secret@www.youtube.com/watch?v=${ID}`],
    ['a port', `https://www.youtube.com:8443/watch?v=${ID}`],
    ['a trailing dot', `https://www.youtube.com./watch?v=${ID}`],
    ['a host that is a word every object knows', 'https://constructor/x'],
    ['javascript:', 'javascript:alert(1)'],
    ['javascript: with a host', 'JavaScript://www.youtube.com/embed/%0Aalert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['an entity in the scheme', 'java&#115;cript:alert(1)'],
    ['blob:', `blob:https://www.youtube.com/${ID}`],
    ['ftp', `ftp://www.youtube.com/watch?v=${ID}`],
    ['a channel', 'https://www.youtube.com/@someone'],
    ['a video id with more in it', 'https://www.youtube.com/watch?v=%22onload%3D%22alert'],
    ['a Vimeo page', 'https://vimeo.com/features'],
    ['the Google Docs home', 'https://docs.google.com/document/u/0/'],
    ['a Drive address without a file', 'https://drive.google.com/open?id='],
    ['a place on the map', 'https://www.google.com/maps/place/Pune/@18.5,73.8,12z'],
    ['a short map link', 'https://maps.app.goo.gl/abc'],
    ['a search', 'https://www.google.com/search?q=maps'],
    ['a CodePen profile', 'https://codepen.io/someone'],
    ['a Figma page', 'https://www.figma.com/pricing'],
    ['a calendar id that is not one', 'https://calendar.google.com/calendar/u/0?cid=%%%'],
  ])('refuses %s', (label, address) => {
    expect(toEmbedSrc(address)).toBe('');
    expect(toEmbed(address)).toBe(null);
  });

  it.each([
    ['another site', 'https://example.com/watch?v=dQw4w9WgXcQ'],
    ['a look-alike host', `https://www.youtube.com.evil.example/watch?v=${ID}`],
    ['a look-alike host in front', `https://evil-youtube.com/watch?v=${ID}`],
    ['a backslash trick', `https://evil.example\\@www.youtube.com/watch?v=${ID}`],
  ])('does not know %s', (label, address) => {
    expect(toEmbedSrc(address)).toBe('');
  });

  it('does not let a page climb out of the path it is given', () => {
    const src = toEmbedSrc('https://www.youtube.com/embed/../redirect?q=https://evil.example');
    expect(src).toBe('');
    expect(toEmbedSrc('https://player.vimeo.com/video/../../x')).toBe('');
  });
});

describe('readEmbedCode', () => {
  const frame = attributes => `<iframe ${attributes}></iframe>`;

  it('takes the address, title and size, and nothing else', () => {
    const code = frame(`onload="alert(1)" srcdoc="<b>x</b>" style="position:fixed" src="https://www.youtube.com/embed/${ID}" title="A &quot;song&quot;" width="560" height="315"`);
    // `>` in an attribute ends the tag as markdown's readers have always had it.
    expect(readEmbedCode(code)).toBe(null);
    expect(readEmbedCode(code.replace('<b>x</b>', 'x'))).toEqual([{
      src: `https://www.youtube.com/embed/${ID}`, title: 'A "song"', width: 560, height: 315,
    }]);
  });

  it('finds the frame in what sites wrap around it', () => {
    const vimeo = '<div style="padding:56% 0 0 0"><iframe src="https://player.vimeo.com/video/1?h=2&amp;badge=0" allowfullscreen></iframe></div><script src="https://player.vimeo.com/api/player.js"></script>';
    expect(readEmbedCode(vimeo)).toEqual([expect.objectContaining({ src: 'https://player.vimeo.com/video/1?h=2&badge=0' })]);
  });

  it('puts an old address on https', () => {
    expect(readEmbedCode(frame(`src='//www.youtube.com/embed/${ID}'`))[0].src).toBe(`https://www.youtube.com/embed/${ID}`);
    expect(readEmbedCode(frame(`src=http://www.youtube.com/embed/${ID}`))[0].src).toBe(`https://www.youtube.com/embed/${ID}`);
  });

  it.each([
    ['a page that cannot be shown', frame(`src="https://www.youtube.com/watch?v=${ID}"`)],
    ['one good frame beside a bad one', frame(`src="https://www.youtube.com/embed/${ID}"`) + frame('src="https://localhost/"')],
    ['no address', frame('width="1"')],
    ['a script', '<script>alert(1)</script>'],
    ['javascript:', frame('src="javascript:alert(1)"')],
    ['javascript: in entities', frame('src="java&#115;cript:alert(1)"')],
    ['text with a frame in it', `Look: ${frame(`src="https://www.youtube.com/embed/${ID}"`)}`],
    ['an address', `https://www.youtube.com/embed/${ID}`],
    ['nothing', ''],
  ])('refuses %s', (label, code) => {
    expect(readEmbedCode(code)).toBe(null);
  });
});

describe('toEmbed', () => {
  it.each([
    ['https://example.com/a?b=1&c=2#d', 'https://example.com/a?b=1&c=2#d'],
    ['example.com', 'https://example.com/'],
    ['http://example.com/a', 'https://example.com/a'],
    ['https://example.com:8443/a', 'https://example.com:8443/a'],
  ])('takes %s as it is, with room to read it', (address, src) => {
    expect(toEmbed(address)).toEqual({
      src, title: '', width: 0, height: 480,
    });
  });

  it('gives players and documents a height, and videos their shape', () => {
    const height = address => toEmbed(address).height;
    expect(height('https://open.spotify.com/track/abc')).toBe(152);
    expect(height('https://open.spotify.com/album/abc')).toBe(352);
    expect(height(`https://docs.google.com/document/d/${DOC}/edit`)).toBeGreaterThan(300);
    expect(height(`https://youtu.be/${ID}`)).toBe(0);
    expect(height(`https://docs.google.com/presentation/d/${DOC}/edit`)).toBe(0);
  });

  it('keeps the size and title of an embed code', () => {
    expect(toEmbed('<iframe src="https://open.spotify.com/embed/track/x" width="100%" height="152" title="Song"></iframe>'))
      .toEqual({
        src: 'https://open.spotify.com/embed/track/x', title: 'Song', width: 0, height: 152,
      });
  });
});

describe('embedAttributes', () => {
  it('leaves out what the code did not give, and the code itself', () => {
    expect(embedAttributes({
      src: 'https://www.loom.com/embed/x', title: '', width: 0, height: 0,
    })).toEqual({
      src: 'https://www.loom.com/embed/x', title: null, width: null, height: null, source: null,
    });
  });
});

describe('pageAddress', () => {
  it.each([
    [`https://www.youtube.com/embed/${ID}`, `https://www.youtube.com/watch?v=${ID}`],
    [`https://www.youtube-nocookie.com/embed/${ID}?start=43`, `https://www.youtube.com/watch?v=${ID}&t=43`],
    ['https://www.youtube.com/embed/videoseries?list=PL1', 'https://www.youtube.com/playlist?list=PL1'],
    ['https://player.vimeo.com/video/123', 'https://vimeo.com/123'],
    ['https://player.vimeo.com/video/123?h=abc#t=10s', 'https://vimeo.com/123/abc#t=10s'],
    ['https://www.loom.com/embed/abc', 'https://www.loom.com/share/abc'],
    ['https://open.spotify.com/embed/track/abc', 'https://open.spotify.com/track/abc'],
    ['https://www.figma.com/embed?embed_host=share&url=https%3A%2F%2Fwww.figma.com%2Fdesign%2Fabc%2FPlan',
      'https://www.figma.com/design/abc/Plan'],
  ])('opens the page of %s', (src, page) => {
    expect(pageAddress(src)).toBe(page);
  });

  it.each([
    'https://www.figma.com/embed?url=javascript%3Aalert(1)',
    'https://www.figma.com/embed?url=https%3A%2F%2Fwww.figma.com.evil.example%2F',
    'https://docs.google.com/document/d/x/preview',
  ])('opens %s itself', (src) => {
    expect(pageAddress(src)).toBe(src);
  });
});

describe('whyNoEmbed', () => {
  it.each([
    ['', /first/],
    ['https://www.google.com/maps/place/Pune', /Share/],
    ['https://maps.app.goo.gl/abc', /Share/],
    ['<iframe src="javascript:alert(1)"></iframe>', /embed code/],
    ['https://www.figma.com/pricing', /cannot be embedded/],
    ['vimeo.com/features', /cannot be embedded/],
    ['javascript:alert(1)', /not look like a link/],
    ['some words', /not look like a link/],
  ])('explains %s', (text, message) => {
    expect(toEmbed(text)).toBe(null);
    expect(whyNoEmbed(text)).toMatch(message);
  });
});
