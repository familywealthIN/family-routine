/**
 * For the specs: the web, without the network. Call `fakeWeb(page)` before
 * `open`. `picture(600, 400)` is the address of a picture of that size, and
 * `MISSING` that of one that is not there.
 */
const HOST = 'https://pictures.example';

const picture = (width, height, name = 'photo') => `${HOST}/${name}-${width}x${height}.png`;
const MISSING = `${HOST}/missing.png`;

function drawing(width, height) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#7fb7d9"/><stop offset="1" stop-color="#e8c39e"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/><circle cx="75%" cy="30%" r="${Math.min(width, height) / 9}" fill="#fff6df"/>
  </svg>`;
}

/** `allow`: hosts to let through after all, for looking at real fonts. */
async function fakeWeb(page, { allow = [] } = {}) {
  const asked = [];
  await page.context().route(url => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => {
    const url = new URL(route.request().url());
    if (allow.includes(url.hostname)) return route.continue();
    asked.push(url.href);
    const size = /-(\d+)x(\d+)\.png$/.exec(url.pathname);
    if (url.origin === HOST && size) {
      return route.fulfill({ contentType: 'image/svg+xml', body: drawing(Number(size[1]), Number(size[2])) });
    }
    if (route.request().resourceType() === 'document') {
      return route.fulfill({
        contentType: 'text/html',
        body: '<body style="margin:0;background:#223;color:#fff;font:16px sans-serif"><p style="padding:16px;margin:0">A frame</p>',
      });
    }
    if (/^fonts\./.test(url.hostname)) return route.fulfill({ contentType: 'text/css', body: '' });
    return route.fulfill({ status: 404, body: '' });
  });
  return asked;
}

module.exports = { fakeWeb, picture, MISSING };
