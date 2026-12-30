import { isPictureFile, toPictureAddress } from './pictureAddress';

describe('toPictureAddress', () => {
  it.each([
    ['https://example.com/a.png', 'https://example.com/a.png'],
    ['  http://example.com/a?size=2#x ', 'http://example.com/a?size=2#x'],
    ['//example.com/a.png', 'https://example.com/a.png'],
    ['example.com/a.png', 'https://example.com/a.png'],
    ['HTTPS://EXAMPLE.com/A.png', 'https://example.com/A.png'],
    ['https://example.com/a"b.png', 'https://example.com/a%22b.png'],
  ])('takes %s', (text, address) => {
    expect(toPictureAddress(text)).toBe(address);
  });

  it.each([
    '', '   ', undefined, null, 'cat', 'a cat.png', 'cat.png and more', '/a.png', 'https://',
    'javascript:alert(1)', 'JAVASCRIPT:alert(1)//example.com/a.png', 'java\nscript:alert(1)',
    'data:image/png;base64,iVBORw0KGgo=', 'blob:https://example.com/1', 'file:///etc/passwd', 'ftp://example.com/a.png',
    'https://user:secret@example.com/a.png', 'https://example.com@evil.example/a.png',
  ])('refuses %j', (text) => {
    expect(toPictureAddress(text)).toBe('');
  });
});

describe('isPictureFile', () => {
  it.each([
    'https://example.com/a.png', 'http://example.com/a.JPG', 'https://example.com/a.jpeg?x=1#y',
    'https://example.com/a.gif', 'https://example.com/a.webp', 'https://example.com/a.svg', 'https://example.com/a.avif',
  ])('knows %s', (text) => {
    expect(isPictureFile(text)).toBe(true);
  });

  it.each([
    'https://example.com/a', 'https://example.com/png', 'https://example.com/a.pdf', 'https://example.com/?f=a.png',
    'example.com/a.png', 'a.png', 'javascript:a.png', 'https://example.com/a.png b', '',
  ])('does not take %j for one', (text) => {
    expect(isPictureFile(text)).toBe(false);
  });
});
