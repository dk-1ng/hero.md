import MarkdownIt from 'markdown-it';
import { describe, expect, test } from 'vitest';
import { mathPlugin } from './math';
import { renderMarkdown } from './pipeline';

async function render(src: string, opts?: Parameters<typeof renderMarkdown>[1]) {
  const r = await renderMarkdown(src, opts);
  const doc = new DOMParser().parseFromString(r.html, 'text/html');
  return { ...r, doc };
}

describe('GFM features', () => {
  test('GFM table', async () => {
    const { doc } = await render('| a | b |\n|---|---|\n| 1 | 2 |');
    expect(doc.querySelector('table')).not.toBeNull();
    expect(doc.querySelectorAll('th')).toHaveLength(2);
  });

  test('table column alignment survives as the align attribute, without style', async () => {
    const { doc } = await render('| a | b | c | d |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | 4 |');
    const aligns = (sel: string) => [...doc.querySelectorAll(sel)].map((c) => c.getAttribute('align'));
    expect(aligns('th')).toEqual(['left', 'center', 'right', null]);
    expect(aligns('td')).toEqual(['left', 'center', 'right', null]);
    expect(doc.querySelector('[style]')).toBeNull();
  });

  test('author style and alignment tricks in table cells stay inert', async () => {
    const { doc } = await render(
      '<table><tr><td style="text-align:center" data-align="right" data-hero-align="right" align="bogus">x</td>' +
        '<td style="position:fixed">y</td></tr></table>\n\n' +
        '| a |\n|:-:|\n| <span style="text-align:right">b</span> |',
    );
    expect(doc.querySelector('[style]')).toBeNull();
    const [first, second] = [...doc.querySelectorAll('table:first-of-type td')];
    expect(first.getAttribute('data-align')).toBeNull();
    expect(first.getAttribute('data-hero-align')).toBeNull();
    expect(second.getAttribute('align')).toBeNull();
    const generated = doc.querySelectorAll('table')[1];
    expect(generated.querySelector('th')?.getAttribute('align')).toBe('center');
  });

  test('task list', async () => {
    const { doc } = await render('- [x] a\n- [ ] b');
    const boxes = doc.querySelectorAll('input[type=checkbox]');
    expect(boxes).toHaveLength(2);
    expect([...boxes].every((b) => b.hasAttribute('disabled'))).toBe(true);
    expect(boxes[0].hasAttribute('checked')).toBe(true);
    expect(boxes[1].hasAttribute('checked')).toBe(false);
  });

  test('strikethrough', async () => {
    const { doc } = await render('~~x~~');
    expect(doc.querySelector('s, del')).not.toBeNull();
  });

  test('autolink', async () => {
    const { doc } = await render('https://example.com');
    expect(doc.querySelector('a[href]')).not.toBeNull();
  });

  test('footnote', async () => {
    const { doc } = await render('a[^1]\n\n[^1]: note');
    expect(doc.querySelector('sup.footnote-ref, a.footnote-ref')).not.toBeNull();
    expect(doc.querySelector('section.footnotes')).not.toBeNull();
  });

  test('code block becomes pre > code.language-xxx', async () => {
    const { doc } = await render('```ts\nlet a = 1;\n```');
    expect(doc.querySelector('pre > code.language-ts')).not.toBeNull();
  });
});

describe('front matter', () => {
  test('hidden at the start of the file', async () => {
    const { html } = await render('---\ntitle: X\n---\n# T');
    expect(html).not.toContain('title: X');
    expect(html).toContain('T');
  });

  test('hidden after a BOM with CRLF line endings', async () => {
    const { html } = await render('\uFEFF---\r\ntitle: X\r\n---\r\n# T');
    expect(html).not.toContain('title: X');
  });

  test('a horizontal rule elsewhere stays a rule', async () => {
    const { doc, html } = await render('# T\n\n---\ntitle: X\n---\n\ntext');
    expect(doc.querySelector('hr')).not.toBeNull();
    expect(html).toContain('title: X');
  });

  test('an unclosed opening rule does not swallow the document', async () => {
    const { html, doc } = await render('---\n# T\n\nbody text');
    expect(doc.querySelector('hr')).not.toBeNull();
    expect(html).toContain('body text');
  });
});

describe('headings', () => {
  test('headings get ids', async () => {
    const r = await render('# Olá Mundo\n## Olá Mundo');
    expect(r.headings).toEqual([
      { level: 1, text: 'Olá Mundo', id: 'olá-mundo' },
      { level: 2, text: 'Olá Mundo', id: 'olá-mundo-1' },
    ]);
    expect(r.doc.querySelector('h1')?.id).toBe('olá-mundo');
    expect(r.doc.querySelector('h2')?.id).toBe('olá-mundo-1');
  });

  test('ids that collide with document properties are kept', async () => {
    const r = await render('# Images\n\n# Title\n\n# Forms');
    expect(r.doc.querySelectorAll('h1')[0].id).toBe('images');
    expect(r.doc.querySelectorAll('h1')[1].id).toBe('title');
    expect(r.doc.querySelectorAll('h1')[2].id).toBe('forms');
  });

  test('duplicate suffix never yields two equal ids', async () => {
    const r = await render('# a\n# a\n# a-1\n# a\n# a-1');
    const ids = r.headings.map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, 3)).toEqual(['a', 'a-1', 'a-1-1']);
  });

  test('text is the visible text without markup', async () => {
    const r = await render('## Hello *world* `code` [link](http://x.y) ![alt](a.png) <b>bold</b>');
    expect(r.headings[0].text).toBe('Hello world code link alt bold');
  });

  test('empty slug falls back to a valid id', async () => {
    const r = await render('# !!!');
    expect(r.headings[0].id).not.toBe('');
  });

  test('ids are not taken from the author raw HTML', async () => {
    const r = await render('<h2 data-hero-h="0">x</h2>\n\n# Real');
    expect(r.headings).toHaveLength(1);
    expect(r.doc.querySelectorAll('h2')[0]?.id ?? '').toBe('');
    expect(r.doc.querySelector('h1')?.id).toBe('real');
  });

  test('a large document renders in reasonable time', { timeout: 20_000 }, async () => {
    const src = Array.from({ length: 20000 }, () => '## Same\n\ntext').join('\n\n');
    const r = await render(src);
    expect(r.headings).toHaveLength(20000);
    expect(new Set(r.headings.map((h) => h.id)).size).toBe(20000);
  });
});

describe('sanitization', () => {
  test('script removed', async () => {
    const { html } = await render('<script>alert(1)</script>\n\ntext');
    expect(html).not.toContain('script');
    expect(html).toContain('text');
  });

  test('event attribute removed', async () => {
    const { html } = await render('<img src=x onerror="alert(1)">');
    expect(html).not.toContain('onerror');
  });

  test('javascript link removed', async () => {
    const { doc } = await render('[x](javascript:alert(1))\n\n<a href="javascript:alert(1)">y</a>');
    for (const a of doc.querySelectorAll('a')) {
      expect((a.getAttribute('href') ?? '').toLowerCase()).not.toMatch(/^\s*javascript:/);
    }
  });

  test('harmless HTML preserved', async () => {
    const { doc } = await render('<details><summary>a</summary>b</details>');
    expect(doc.querySelector('details')).not.toBeNull();
    expect(doc.querySelector('summary')).not.toBeNull();
  });

  test('forms, frames, styles, svg and similar are removed', async () => {
    const { doc } = await render(
      [
        '<form action="http://evil"><button>go</button><textarea></textarea><select><option>x</option></select></form>',
        '<iframe src="http://evil"></iframe>',
        '<object data="x"></object><embed src="x">',
        '<style>body{display:none}</style>',
        '<base href="http://evil/">',
        '<meta http-equiv="refresh" content="0;url=http://evil">',
        '<link rel="stylesheet" href="http://evil/x.css">',
        '<svg onload="alert(1)"><script>alert(1)</script></svg>',
        '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
        '<p style="position:fixed">styled</p>',
      ].join('\n\n'),
    );
    const sel =
      'form,button,textarea,select,option,iframe,object,embed,style,base,meta,link,svg,math,script,[style]';
    expect(doc.querySelector(sel)).toBeNull();
    expect(doc.body.textContent).toContain('styled');
  });

  test('the only inputs are disabled checkboxes, even from raw HTML', async () => {
    const { doc } = await render(
      '<input type="text" value="x">\n\n<input type="checkbox" checked>\n\n<input type=submit formaction="http://evil">\n\n- [ ] a',
    );
    const inputs = [...doc.querySelectorAll('input')];
    expect(inputs.length).toBeGreaterThan(0);
    for (const i of inputs) {
      expect(i.getAttribute('type')).toBe('checkbox');
      expect(i.hasAttribute('disabled')).toBe(true);
      expect(i.hasAttribute('formaction')).toBe(false);
    }
  });

  test('srcset and target are removed', async () => {
    const { doc } = await render(
      '<img src="a.png" srcset="http://evil/x.png 2x"> <a href="http://x.y" target="_blank">l</a>',
    );
    expect(doc.querySelector('[srcset]')).toBeNull();
    expect(doc.querySelector('[target]')).toBeNull();
  });
});

describe('images', () => {
  const resolveImage = (s: string) => 'asset://' + s;

  test('relative image resolved', async () => {
    const { doc } = await render('![a](img/a.png)', { resolveImage });
    expect(doc.querySelector('img')?.getAttribute('src')).toBe('asset://img/a.png');
  });

  test('absolute http, https and data sources stay intact', async () => {
    const data = 'data:image/png;base64,AAAA';
    const { doc } = await render(
      `![a](https://x.y/a.png)\n\n![b](http://x.y/b.png)\n\n![c](${data})`,
      { resolveImage },
    );
    const srcs = [...doc.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toEqual(['https://x.y/a.png', 'http://x.y/b.png', data]);
  });

  test('embedded HTML images are resolved too', async () => {
    const { doc } = await render('<img src="pics/b.png" alt="b">', { resolveImage });
    expect(doc.querySelector('img')?.getAttribute('src')).toBe('asset://pics/b.png');
  });

  test('the resolver receives the percent-decoded source', async () => {
    const seen: string[] = [];
    await render('<img src="my%20pic.png"> <img src="bad%E0%A4%A.png"> <img src="a%25b.png">', {
      resolveImage: (s) => (seen.push(s), s),
    });
    expect(seen[0]).toBe('my pic.png');
    expect(seen[1]).toBe('bad%E0%A4%A.png');
    expect(seen[2]).toBe('a%b.png');
  });

  test('a resolver result with markup characters cannot inject markup', async () => {
    const { doc } = await render('![a](x.png)', {
      resolveImage: () => '"><script>alert(1)</script><img src="',
    });
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelectorAll('img')).toHaveLength(1);
  });

  test('images stay untouched without a resolver', async () => {
    const { doc } = await render('![a](img/a.png)');
    expect(doc.querySelector('img')?.getAttribute('src')).toBe('img/a.png');
  });

  test('sources that point at the internal asset protocol are removed', async () => {
    const srcs = [
      'asset://localhost/C%3A/secret.png',
      'asset:foo',
      'ASSET://localhost/x.png',
      ' asset://localhost/x.png',
      'http://asset.localhost/C%3A/x.png',
      'https://asset.localhost/C%3A/x.png',
      'HTTPS://Asset.Localhost/x.png',
      '//asset.localhost/x.png',
      'https://asset.localhost./x.png',
      'http:\\\\asset.localhost/x.png',
    ];
    const html = srcs.map((s) => `<img src="${s}">`).join('\n\n');
    const seen: string[] = [];
    const { doc } = await render(html + '\n\n![m](asset://localhost/m.png)', {
      resolveImage: (s) => (seen.push(s), s),
    });
    for (const img of doc.querySelectorAll('img')) {
      expect(img.hasAttribute('src')).toBe(false);
    }
    expect(seen).toEqual([]);
  });

  test('links to the internal asset protocol lose their href', async () => {
    const { doc } = await render('<a href="http://asset.localhost/x">a</a> [b](asset://localhost/y)');
    for (const a of doc.querySelectorAll('a')) expect(a.hasAttribute('href')).toBe(false);
  });
});

describe('raw HTML never swallows what follows it', () => {
  const tail = '\n\n## Next\n\nrest of document';
  const swallowing = [
    'script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript',
    'plaintext', 'template', 'select', 'frameset', 'svg', 'math', 'mi', 'mn', 'mo', 'ms', 'mtext',
    'annotation-xml', 'desc', 'foreignObject', 'selectedcontent',
  ];

  /** Renders `src` plus a heading and a paragraph, which must both come out whole. */
  async function renderWithTail(src: string) {
    const r = await render(src + tail);
    const inHtml = [...r.doc.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => ({
      level: Number(h.tagName.slice(1)),
      text: h.textContent?.replace(/\s+/g, ' ').trim(),
      id: h.id,
    }));
    expect(inHtml).toEqual(r.headings);
    expect(r.headings.at(-1)).toEqual({ level: 2, text: 'Next', id: 'next' });
    const paragraphs = [...r.doc.querySelectorAll('p')].map((p) => p.textContent);
    expect(paragraphs).toContain('rest of document');
    expect(r.html).not.toContain('data-hero-');
    expect(r.html).not.toContain('<!--');
    expect(r.doc.querySelector(swallowing.join(','))).toBeNull();
    return { ...r, text: r.doc.body.textContent ?? '' };
  }

  const shapes: [string, (tag: string) => string][] = [
    ['lone opener', (t) => `<${t}>`],
    ['lone opener, upper case with attributes', (t) => `<${t.toUpperCase()} a="x>y" b='z'>`],
    ['lone opener with a slash', (t) => `<${t} src="http://evil"/>`],
    ['lone closer', (t) => `</${t}>`],
    ['closed pair', (t) => `<${t}>x</${t}>`],
    ['closing tag with attributes', (t) => `<${t}>x</${t} a=">">`],
    ['nested pair, outer open', (t) => `<${t}> in <${t}></${t}>`],
    ['nested pair, both closed', (t) => `<${t}><${t}></${t}></${t}>`],
    ['comment hiding the closer', (t) => `<${t}><!--<${t}></${t}>-->`],
    ['comment left open inside', (t) => `<${t}><!--</${t}>`],
    ['crossed with another element', (t) => `<${t}><template></${t}></template><svg>`],
    ['no-break space in the tag', (t) => `<b c="><${t}>">`],
    ['incomplete opener', (t) => `<${t}`],
    ['incomplete opener with an open quote', (t) => `<${t} title="x`],
    ['incomplete closer', (t) => `<${t}>x</${t}`],
  ];

  describe.each(shapes)('%s', (_name, shape) => {
    test.each(swallowing)('%s', async (tag) => {
      const raw = shape(tag);
      for (const src of [
        `Before ${raw} after.`,
        raw,
        `<div>\n${raw}\n</div>`,
        `> ${raw}`,
        `- <div>${raw}`,
        `# Use ${raw}`,
        `note ^[${raw}]`,
      ]) {
        await renderWithTail(src);
      }
    });
  });

  test.each([
    '<!--', '<!-- x', '<!-- x --!>', '<!-->', '<!--->', '<?php x', '<?php x ?>', '<!DOCTYPE', '<!',
    '<!doctype html>', '<![CDATA[ x', '<![CDATA[ x ]]>', '</3 x', '</>', '<3', '<',
    '<div', '<div title="x', "<div title='x", '<div title=', '<div title', '</div', '<a b="c" d',
    '<form><input type="checkbox" name="nodeName">', '</body></html>', '<body><head>',
  ])('other markup: %s', async (raw) => {
    for (const src of [`Before ${raw} after.`, raw, `<div>\n${raw}`, `<div>${raw}\n</div>`]) {
      await renderWithTail(src);
    }
  });

  test('a lone opener is shown as written', async () => {
    expect((await renderWithTail('Use <title> here.')).text).toContain('Use <title> here.');
    expect((await renderWithTail('<iframe src="a&amp;b">')).text).toContain(
      '<iframe src="a&amp;b">',
    );
    const { headings } = await renderWithTail('# The <title> tag');
    expect(headings[0].text).toBe('The <title> tag');
  });

  test('a lone opener next to a comment keeps its element', async () => {
    const inline = await renderWithTail('Use <title> here <!-- note -->.');
    expect(inline.text).toContain('Use <title> here .');
    const block = await renderWithTail('<div>\n<title> x\n<!-- note -->\n</div>');
    expect(block.doc.querySelector('div')?.textContent).toContain('<title> x');
  });

  test('an incomplete tag is shown and the rest of its block still renders', async () => {
    const { doc, text } = await renderWithTail('<div>\n<b title="x\n<i>y</i>\n</div>');
    expect(text).toContain('<b title="x');
    expect(doc.querySelector('div i')?.textContent).toBe('y');
  });

  test('a closed pair is dropped with its content', async () => {
    const inline = await renderWithTail('a <script>alert("*1*", https://x.y)</script> b');
    expect(inline.doc.querySelector('p')?.innerHTML).toBe('a  b');
    const block = await renderWithTail(
      '<div>\n<script>\nif (a<b) write("<script src=\'x\'>");\n</script>\nkept\n</div>',
    );
    expect(block.doc.querySelector('div')?.textContent?.trim()).toBe('kept');
    const nested = await renderWithTail('<svg><svg></svg><text>hidden</text></svg>');
    expect(nested.text).not.toContain('hidden');
  });

  test('a pair that crosses Markdown markup leaves the markup balanced', async () => {
    const { doc } = await renderWithTail('a <svg> b *c </svg> d* e');
    expect(doc.querySelector('p')?.innerHTML).toBe('a <em> d</em> e');
  });

  test.each([
    ['script', '<div>\n<script>\n\nhidden(1)\n\n</script>\nkept\n</div>'],
    ['style, closed inside a paragraph', '<div>\n<style>\n\n.hidden { top: 0 }\n</style>\nkept\n</div>'],
    ['title', '<div><title>\n\nhidden\n\n</title>kept</div>'],
    ['svg', '<svg>\n<path d="x"/>\n\n<text>hidden</text>\n\n- hidden\n\n</svg>\n\nkept'],
    ['comment', '<div>\n<!--\n\nhidden\n\n-->\nkept\n</div>'],
    ['comment, closed in an HTML block', '<div>\n<!--\n\n<p>hidden</p>\n-->\nkept\n</div>'],
  ])('a pair split by blank lines is dropped: %s', async (_name, src) => {
    const { text } = await renderWithTail(src);
    expect(text).not.toContain('hidden');
    expect(text).not.toContain('<');
    expect(text).not.toContain('-->');
    expect(text).toContain('kept');
  });

  test('a split pair never reaches past a heading, its container or a paragraph', async () => {
    const heading = await renderWithTail('<iframe>\n\none\n\n# Mid\n\ntwo\n\n</iframe>');
    expect(heading.headings.map((h) => h.text)).toEqual(['Mid', 'Next']);
    expect(heading.text).toMatch(/<iframe>\s*one\s*Mid\s*two/);
    const quote = await renderWithTail('> <iframe>\n\none\n\n</iframe>');
    expect(quote.text).toMatch(/<iframe>\s*one/);
    const prose = await renderWithTail('Open with <title> first.\n\none\n\nClose with </title> last.');
    expect(prose.text).toMatch(/Open with <title> first\.\s*one\s*Close with {2}last\./);
  });

  test('a block is not ended by the closing tag of another element', async () => {
    const { headings } = await renderWithTail('<script>\n\n# Mid\n\n<pre>x</pre>');
    expect(headings.map((h) => h.text)).toEqual(['Mid', 'Next']);
  });

  test('ordinary raw HTML renders as written', async () => {
    const html = async (src: string) => (await render(src)).html.trim();
    for (const src of [
      '<details open="">\n<summary>a &amp; b</summary>\nc\n</details>',
      '<div align="center" title="a &gt; b">\n  <b>x</b>\n  <br>\n  y\n</div>',
      '<table>\n<tbody><tr><td>1</td></tr>\n</tbody></table>',
      '<pre>a\n\n  b &lt;c&gt;\n</pre>',
      '<div><video controls="" src="a.mp4"></video></div>',
    ]) {
      expect(await html(src)).toBe(src);
    }
    expect(await html('Press <kbd>Ctrl</kbd><br/>now')).toBe('<p>Press <kbd>Ctrl</kbd><br>now</p>');
    const { doc } = await render(
      '<details>\n<summary>s</summary>\n\n## In\n\n*text* <!-- gone -->\n\n</details>\n\nout',
    );
    expect(doc.querySelector('details h2')?.id).toBe('in');
    expect(doc.querySelector('details em')?.textContent).toBe('text');
    expect(doc.querySelector('details')?.textContent).not.toContain('out');
  });

  // Linear work takes a second or two here; a quadratic step goes well past the limit.
  const many = 200_000;
  test.each([
    ['lone openers in lines', '<script>\n'.repeat(many)],
    ['lone openers in one block', '<iframe>'.repeat(many)],
    ['lone openers in many blocks', '<iframe>\n\n'.repeat(many)],
    [
      'blocks without a terminator',
      '<script>\n\n'.repeat(many / 10) + `<!--${'x'.repeat(20_000_000)}-->`,
    ],
    ['nested pairs', '<svg>'.repeat(many) + '</svg>'.repeat(many)],
    ['open comments', '<!--'.repeat(many)],
    ['open instructions', '<?'.repeat(many)],
    ['incomplete tags', '<a '.repeat(many) + 'b=">'],
    ['incomplete tags with open quotes', '<a b=\'"'.repeat(many) + '>'],
    ['incomplete closers', '</script '.repeat(many)],
  ])('stays linear: %s', { timeout: 20_000 }, async (_name, src) => {
    await renderWithTail(`<div>\n${src}`);
  });
});

describe('non-relative image sources never reach the resolver', () => {
  const bad = [
    '![a](\\\\\\\\server\\share\\x.png)',
    '![a](//server/x.png)',
    '![a](/\\server/share/x.png)',
    '<img src="\\/server/x.png">',
    // Absolute local paths reach it only for image files (see "images with an absolute local path").
    '![a](C:/x.txt)',
    '![a](C:\\x.html)',
    '![a](file:///C:/x.exe)',
    '![a](file://server/x.png)',
    '![a](asset://localhost/x.png)',
    '![a](%2F%2Fserver/x.png)',
    '![a](%5C%5Cserver%5Cx.png)',
    '![a](%43%3A/x.txt)',
    '![a](%68ttp://x.y/a.png)',
    '<img src="/%09/server/x.png">',
    '<img src="//server/x.png">',
  ];

  test.each(bad)('%s', async (src) => {
    const seen: string[] = [];
    const { doc } = await render(src, { resolveImage: (s) => (seen.push(s), 'asset://' + s) });
    expect(seen).toEqual([]);
    for (const img of doc.querySelectorAll('img')) expect(img.hasAttribute('src')).toBe(false);
  });

  test('genuine http, https and data sources stay untouched', async () => {
    const { doc } = await render(
      '<img src="http://x.y/a.png"><img src="HTTPS://x.y/b.png"><img src="data:image/png;base64,AAAA">',
      { resolveImage: () => 'nope' },
    );
    expect([...doc.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([
      'http://x.y/a.png',
      'HTTPS://x.y/b.png',
      'data:image/png;base64,AAAA',
    ]);
  });
});

describe('image maps', () => {
  test('map, area and usemap are removed', async () => {
    const { doc } = await render(
      '<img src="a.png" usemap="#m"><map name="m"><area shape="rect" coords="0,0,9,9" href="http://evil/"></map>',
    );
    expect(doc.querySelector('map,area,[usemap]')).toBeNull();
    expect(doc.querySelector('img')).not.toBeNull();
  });
});

describe('leftovers from the first review', () => {
  test('heading ids do not collide with ids written by the author', async () => {
    const r = await render('<p id="install">x</p>\n\n# Install\n\n# Install');
    expect(r.headings.map((h) => h.id)).toEqual(['install-1', 'install-2']);
    const ids = [...r.doc.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('heading ids do not collide with footnote ids', async () => {
    const plain = await render('a[^1]\n\n[^1]: note');
    const footnoteIds = [...plain.doc.querySelectorAll('[id]')].map((e) => e.id);
    expect(footnoteIds.length).toBeGreaterThan(0);
    const headings = footnoteIds.map((i) => `# ${i}`).join('\n\n');
    const r = await render(`a[^1]\n\n[^1]: note\n\n${headings}`);
    const ids = [...r.doc.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('data attributes and download written by the author are removed', async () => {
    const { doc } = await render(
      '<div data-tauri-drag-region data-x="1">a</div>\n\n<a href="b.md" download>b</a>',
    );
    expect(doc.querySelector('[data-tauri-drag-region],[data-x],[download]')).toBeNull();
  });

  test('a scheme with a digit is not on the allowlist', async () => {
    const { doc } = await render('<a href="x1:foo">a</a> <a href="foo1/bar">b</a> <a href="h2:x">c</a>');
    const hrefs = [...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([null, 'foo1/bar', null]);
  });

  test('text inside removed inline elements is not heading text', async () => {
    const r = await render('# A <script>hid</script> D\n\n# B <style>hid</style> E');
    expect(r.headings.map((h) => h.text)).toEqual(['A D', 'B E']);
  });

  test('a rule pair around text is not front matter', async () => {
    const { html, doc } = await render('---\n\nintro text\n\n---\n\nmore');
    expect(html).toContain('intro text');
    expect(doc.querySelectorAll('hr')).toHaveLength(2);
  });

  test('empty front matter is still hidden', async () => {
    const { html } = await render('---\n---\n# T');
    expect(html).not.toContain('<hr');
  });
});

describe('code highlighting', () => {
  test('highlighted code', async () => {
    const { doc } = await render('```js\nconst a = 1\n```');
    const pre = doc.querySelector('pre');
    expect(pre).not.toBeNull();
    expect(pre?.querySelector('span[style], span[class]')).not.toBeNull();
    expect(pre?.textContent).toContain('const a = 1');
    expect(doc.querySelector('pre code.language-js')).not.toBeNull();
  });

  test('both themes come out in one HTML', async () => {
    const { html } = await render('```js\nconst a = 1\n```');
    expect(html).toContain('--shiki-light');
    expect(html).toContain('--shiki-dark');
  });

  test('an unknown language does not break', async () => {
    const { doc } = await render('```xyzzy\nabc\n```');
    expect(doc.querySelector('pre')?.textContent).toContain('abc');
    expect(doc.querySelector('pre code.language-xyzzy')).not.toBeNull();
  });

  test('a block without a language stays plain', async () => {
    const { doc } = await render('```\nplain <b>\n```');
    expect(doc.querySelector('pre')?.textContent).toBe('plain <b>\n');
    expect(doc.querySelector('pre b')).toBeNull();
  });

  test('code that contains HTML stays inert', async () => {
    for (const lang of ['html', 'xyzzy', '']) {
      const { doc, html } = await render(
        `\`\`\`${lang}\n<img src=x onerror=alert(1)><script>alert(2)</script>\n\`\`\``,
      );
      expect(doc.querySelector('img, script')).toBeNull();
      expect(html).not.toMatch(/<img/i);
      expect(doc.querySelector('pre')?.textContent).toContain('<img src=x onerror=alert(1)>');
    }
  });

  test('the language cannot break out of its attribute', async () => {
    const { doc } = await render('```"><img src=x onerror=alert(1)>\ncode\n```');
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('pre')?.textContent).toContain('code');
  });

  test('author style attributes are still removed next to highlighted code', async () => {
    const { doc } = await render(
      '<span style="color:red">x</span>\n\n```js\nlet a\n```\n\n<div style="position:fixed">y</div>',
    );
    const own = [...doc.querySelectorAll('[style]')].filter((el) => !el.closest('pre'));
    expect(own).toEqual([]);
  });

  test('an author pre cannot pass as a highlighted block', async () => {
    const { doc } = await render('<pre class="shiki" style="color:red"><code>x</code></pre>');
    expect(doc.querySelector('[style]')).toBeNull();
  });

  test('many code blocks yield to the event loop', { timeout: 60_000 }, async () => {
    const block =
      '```js\nfunction f(a, b) { return a + b * 2; }\nconst x = [1, 2, 3].map((n) => n * 2);\n```';
    let ticks = 0;
    const timer = setInterval(() => ticks++, 0);
    try {
      const r = await render(Array.from({ length: 300 }, () => block).join('\n\n'));
      expect(r.doc.querySelectorAll('pre span[style], pre span[class]').length).toBeGreaterThan(300);
    } finally {
      clearInterval(timer);
    }
    expect(ticks).toBeGreaterThan(2);
  });
});

describe('math', () => {
  test('inline math', async () => {
    const { doc } = await render('so $a^2$ here');
    expect(doc.querySelector('p .katex')).not.toBeNull();
  });

  test('block math', async () => {
    const { doc } = await render('$$\n\\frac{1}{2}\n$$');
    expect(doc.querySelector('.katex-display')).not.toBeNull();
  });

  test('one-line block math', async () => {
    const { doc } = await render('$$ x^2 $$');
    expect(doc.querySelector('.katex-display')).not.toBeNull();
  });

  test('invalid LaTeX does not break', async () => {
    const { doc } = await render('$\\frac{$ and the rest');
    expect(doc.body.textContent).toContain('the rest');
  });

  test('a plain dollar sign is not math', async () => {
    for (const src of ['costs $5 and $10', 'only one $ here', 'US$ 5 and US$ 6']) {
      const { doc } = await render(src);
      expect(doc.querySelector('.katex')).toBeNull();
      expect(doc.body.textContent).toContain('$');
    }
  });

  test('math next to ordinary prices', async () => {
    const { doc } = await render('costs $5 and $10 or $x$');
    expect(doc.querySelectorAll('.katex')).toHaveLength(1);
    expect(doc.body.textContent).toContain('$5 and $10');
  });

  test('delimiters in code are not math', async () => {
    const { doc } = await render('`$a^2$`\n\n```\n$b^2$\n\n$$\nc\n$$\n```\n\n    $$\n    d\n    $$');
    expect(doc.querySelector('.katex')).toBeNull();
    expect(doc.body.textContent).toContain('$a^2$');
    expect(doc.body.textContent).toContain('$b^2$');
  });

  test('an escaped dollar is not math', async () => {
    const { doc } = await render('\\$a\\$ and \\$b$');
    expect(doc.querySelector('.katex')).toBeNull();
  });

  test('an unclosed block does not swallow the document', async () => {
    const { doc } = await render('$$\nx\n\n# After\n\ntext');
    expect(doc.querySelector('.katex')).toBeNull();
    expect(doc.querySelector('h1')?.textContent).toBe('After');
  });

  test('many lines that open a block and never close it stay linear', { timeout: 15_000 }, async () => {
    // Quadratic before: every line scanned to the end of the document.
    const r = await render('$$a\n'.repeat(40_000) + 'end');
    expect(r.doc.body.textContent).toContain('end');
  });

  describe('unclosed block openers scale linearly', () => {
    // Parsing only, so that KaTeX's own (linear) cost does not hide the scan.
    const parser = new MarkdownIt().use(mathPlugin);

    /** Fastest of a few runs: the least disturbed by other work on the machine. */
    function fastestParse(src: string): number {
      let best = Infinity;
      for (let run = 0; run < 5; run++) {
        const start = performance.now();
        parser.parse(src, {});
        best = Math.min(best, performance.now() - start);
      }
      return best;
    }

    test.each([
      ['at top level', (n: number) => '$$1\n'.repeat(n) + 'y\n'],
      ['in a list item, before a lazy line', (n: number) => '- x\n' + '  $$1\n'.repeat(n) + 'y\n'],
      ['in a blockquote, before a lazy line', (n: number) => '> x\n' + '> $$1\n'.repeat(n) + 'y\n'],
      ['in a nested blockquote', (n: number) => '> > x\n' + '> > $$1\n'.repeat(n) + '> y\n'],
    ])('%s', { timeout: 120_000 }, (_shape, doc) => {
      fastestParse(doc(1_000)); // warm up the engine
      const growth = () => fastestParse(doc(16_000)) / Math.max(fastestParse(doc(4_000)), 0.5);
      // Four times the lines: about 4x when linear, 16x when quadratic. A second
      // measurement only runs when the first was disturbed, and quadratic code
      // fails both.
      const first = growth();
      expect(first < 10 ? first : Math.min(first, growth())).toBeLessThan(10);
    });
  });

  test('a formula cannot draw far outside its place', async () => {
    const { html, doc } = await render('$\\rule{500em}{500em}$ and $\\kern{300em}x$');
    const styles = [...doc.querySelectorAll('[style]')].map((e) => e.getAttribute('style')).join(';');
    expect(styles).not.toMatch(/(?:500|300)em/);
    expect(html).toContain('katex');
    expect(doc.body.textContent).toContain('and');
  });

  test('a formula cannot contain a blank line', async () => {
    const { doc } = await render('$$\nx\n\ny\n$$');
    expect(doc.querySelector('.katex')).toBeNull();
  });

  test('a formula cannot contain a line that opens another block', async () => {
    const { doc } = await render('$$a\n$$b\nc$$');
    expect(doc.querySelector('p')?.textContent).toBe('$$a');
    expect(doc.querySelectorAll('.katex-display')).toHaveLength(1);
    expect(doc.querySelector('.katex-display annotation')?.textContent).toBe('b\nc');
  });

  test('a formula ends where its container ends', async () => {
    const { doc } = await render('- $$\n  x\ny\n\n> $$\n> x\n\n$$\nz');
    expect(doc.querySelector('.katex')).toBeNull();
    expect(doc.body.textContent).toContain('y');
  });

  test('math in a heading counts as heading text', async () => {
    const r = await render('# Energy $E=mc^2$');
    expect(r.headings[0].text).toContain('E=mc^2');
    expect(r.doc.querySelector('h1 .katex')).not.toBeNull();
  });

  test('LaTeX that contains HTML stays inert', async () => {
    const { doc, html } = await render(
      '$<img src=x onerror=alert(1)>$ and\n\n$$\n<script>alert(2)</script>\n$$',
    );
    expect(doc.querySelector('img, script')).toBeNull();
    expect(html).not.toMatch(/<img/i);
  });

  test('trust is off: no link, image or class from LaTeX', async () => {
    const { doc, html } = await render(
      '$\\href{javascript:alert(1)}{x}$ $\\url{http://evil}$ $\\includegraphics{http://evil/a.png}$ $\\htmlClass{evil}{y}$',
    );
    expect(doc.querySelector('a, img')).toBeNull();
    expect(doc.querySelector('.evil')).toBeNull();
    expect(html).not.toMatch(/href\s*=|xlink:href/i);
  });

  test('author math, svg and style are still removed in a document with math', async () => {
    const { doc } = await render(
      '$x$\n\n<math><mi>a</mi></math>\n\n<svg><circle r="1"/></svg>\n\n<span style="color:red">s</span>\n\ntail',
    );
    expect(doc.querySelector('.katex')).not.toBeNull();
    const own = [...doc.querySelectorAll('svg, math, [style]')].filter((el) => !el.closest('.katex'));
    expect(own).toEqual([]);
    expect(doc.body.textContent).toContain('tail');
  });

  test('a document without math does not contain KaTeX markup', async () => {
    const { html } = await render('# Title\n\ntext $ not math');
    expect(html).not.toContain('katex');
  });
});

describe('mermaid', () => {
  test('a mermaid block becomes a marker with the source', async () => {
    const { doc } = await render('```mermaid\ngraph TD; A-->B\n```');
    const pre = doc.querySelector('pre[data-mermaid]');
    expect(pre).not.toBeNull();
    expect(pre?.textContent).toBe('graph TD; A-->B\n');
    expect(pre?.classList.contains('mermaid-source')).toBe(true);
    expect(pre?.querySelector('span')).toBeNull();
  });

  test('a mermaid source with HTML stays text', async () => {
    const { doc } = await render('```mermaid\n<img src=x onerror=alert(1)>\n```');
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('pre[data-mermaid]')?.textContent).toContain('<img');
  });

  test('the author cannot write a marker in raw HTML', async () => {
    const { doc } = await render('<pre data-mermaid class="mermaid-source">graph TD; A-->B</pre>');
    expect(doc.querySelector('[data-mermaid]')).toBeNull();
  });
});

describe('images with an absolute local path', () => {
  const resolveImage = (s: string) => 'asset://' + s;
  const srcs = (doc: Document) => [...doc.querySelectorAll('img')].map((i) => i.getAttribute('src'));

  test('drive paths go through the resolver, in Markdown and in HTML', async () => {
    const { doc } = await render(
      '![a](C:\\Users\\DK\\pic.png)\n\n![b](C:/Users/DK/b.JPG)\n\n<img src="D:\\img\\c.svg" alt="c">\n\n![d](%43%3A/d.png)',
      { resolveImage },
    );
    expect(srcs(doc)).toEqual([
      'asset://C:\\Users\\DK\\pic.png',
      'asset://C:\\Users\\DK\\b.JPG',
      'asset://D:\\img\\c.svg',
      'asset://C:\\d.png',
    ]);
  });

  test('file URLs to a local drive go through the resolver', async () => {
    const { doc } = await render('![a](file:///C:/Users/DK/my%20pic.png)\n\n<img src="file:///D:/x/y.gif">', {
      resolveImage,
    });
    expect(srcs(doc)).toEqual(['asset://C:\\Users\\DK\\my pic.png', 'asset://D:\\x\\y.gif']);
  });

  test('anything else stays blocked and never reaches the resolver', async () => {
    const seen: string[] = [];
    const blocked = [
      'C:\\x\\notes.txt',
      'file:///C:/x/a.pdf',
      'file://server/share/a.png',
      '\\\\server\\share\\a.png',
      '\\\\?\\C:\\a.png',
      'C:\\x\\a.md:hidden.png',
      'javascript:alert(1)//a.png',
      'vbscript:x.png',
    ];
    const { doc } = await render(blocked.map((s) => `<img src="${s}">`).join('\n\n'), {
      resolveImage: (s) => (seen.push(s), s),
    });
    for (const img of doc.querySelectorAll('img')) expect(img.hasAttribute('src'), img.outerHTML).toBe(false);
    expect(seen).toEqual([]);
  });

  test('without a resolver an absolute local source is removed', async () => {
    const { doc } = await render('<img src="C:\\x\\a.png"> <img src="file:///C:/x/b.png">');
    for (const img of doc.querySelectorAll('img')) expect(img.hasAttribute('src')).toBe(false);
  });

  test('a link to a file URL is never followable', async () => {
    const { doc } = await render('[a](file:///C:/x/a.pdf) <a href="file:///C:/x/b.png">b</a> <a href="C:\\x\\c.png">c</a>');
    for (const a of doc.querySelectorAll('a')) expect(a.hasAttribute('href'), a.outerHTML).toBe(false);
  });
});
