/** The text and language of a block of code from another app. */

const LINE = /^(DIV|P|LI|TR)$/;

/** Text with its line breaks, however the page made them. */
export function linesIn(element) {
  let text = '';
  const newLine = () => { if (text && !/\n$/.test(text)) text += '\n'; };
  const visit = (node) => {
    if (node.nodeType === 3) text += node.nodeValue;
    if (node.nodeType !== 1) return;
    if (/^(BUTTON|STYLE|SCRIPT|SVG)$/i.test(node.nodeName)) return;
    if (node.nodeName === 'BR') {
      text += '\n';
      return;
    }
    const isLine = LINE.test(node.nodeName);
    if (isLine) newLine();
    Array.from(node.childNodes).forEach(visit);
    if (isLine) newLine();
  };
  Array.from(element.childNodes).forEach(visit);
  return text.replace(/ /g, ' ').replace(/\r\n?/g, '\n');
}

function languageOf(element) {
  const inside = element.querySelector('code');
  const around = [inside, element, element.parentElement, inside && inside.parentElement]
    .filter(Boolean);
  for (let i = 0; i < around.length; i += 1) {
    const named = around[i].getAttribute('data-language') || around[i].getAttribute('data-lang');
    const [, name] = /(?:^|\s)(?:lang(?:uage)?-|highlight-source-)([\w+#.-]+)/
      .exec(around[i].getAttribute('class') || '') || [];
    if (named || name) return (named || name).toLowerCase();
  }
  return '';
}

/** `{ text, language }` of a `<pre>`, without the buttons a page puts in it. */
export function codeOf(pre) {
  const codes = Array.from(pre.querySelectorAll('code'));
  const text = codes.length
    ? codes.map(code => linesIn(code).replace(/\n$/, '')).join('\n')
    : linesIn(pre).replace(/\n$/, '');
  return { text, language: languageOf(pre) };
}
