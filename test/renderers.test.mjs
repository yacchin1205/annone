// What kind a file is taken for, and the page made of it, for the kinds
// whose page is text put together here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { servedAs } from '../server/served.js';
import { classify, HEAD } from '../viewer/classify.js';
import { renderers } from '../viewer/renderers/index.js';

const bytes = (text) => new TextEncoder().encode(text);
const kind = (name, content) => classify(name, content.length, content.subarray(0, HEAD));

test('a file is shown by what its name and its beginning say it is', () => {
  for (const [name, content, expected] of [
    ['figure.PNG', bytes('x'), 'image'],
    ['demo.mp4', bytes('x'), 'media'],
    ['talk.MP3', bytes('x'), 'media'],
    ['paper.pdf', bytes('%PDF-1.4'), 'pdf'],
    ['work.ipynb', bytes('{}'), 'notebook'],
    ['report.md', bytes('# x'), 'markdown'],
    ['notes.txt', bytes('first\n'), 'text'],
    ['fix.patch', bytes('--- a\n+++ b\n'), 'text'],
    ['short.html', bytes('<p>hi</p>'), 'text'],
    ['data.bin', new Uint8Array([0x50, 0x4b, 0, 1, 2]), 'other'],
    ['funny.txt', new Uint8Array([0x63, 0x61, 0x66, 0xc3]), 'other'],
    ['huge.txt', new Uint8Array((8 << 20) + 1).fill(97), 'other'],
    ['huge.md', new Uint8Array((8 << 20) + 1).fill(97), 'other'],
  ]) assert.equal(kind(name, content), expected, name);
  // A character cut by the end of the sample does not make a text binary.
  const long = new Uint8Array(HEAD + 10).fill(97);
  long.set(bytes('あ'), HEAD - 1);
  assert.equal(kind('long.txt', long), 'text');
});

test('a text is a row per line, escaped, with its empty lines and without a line for its final newline', async () => {
  const page = await renderers.text.page({ text: async () => 'first <b>line</b>\nsecond\n\nfourth\n' });
  assert.ok(page.includes('<tr id="L1"><td class="n" data-line="1">1</td><td class="c">first &lt;b&gt;line&lt;/b&gt;</td></tr>'));
  assert.ok(page.includes('<tr id="L3"><td class="n" data-line="3">3</td><td class="c"></td></tr>'));
  assert.ok(page.includes('<tr id="L4"') && !page.includes('id="L5"'));
});

test('a Markdown page says of each block and list item which source lines it came from, leaves raw HTML out and sends links beside the page', async () => {
  const source = "# Report\n\n![plot](../figs/plot.png) and <https://example.com/> and [more](more.md#top) and [gone](nowhere.md) and [top](#report) and https://example.com/bare\n\n<script>fetch('/')</script>\n\n- one\n- two\n  more\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```py\ncode\n```\n";
  const resolve = (to, what) => (to.startsWith('nowhere') ? null : to.includes(':') || to.startsWith('#') ? to : `/${what}/${to}`);
  const page = await renderers.markdown.page({ text: async () => source, resolve });
  for (const want of [
    '<div class="block" data-lines="1-1"><h1>Report</h1>',
    '<div class="block" data-lines="3-3"><p><img src="/image/../figs/plot.png" alt="plot">',
    '<a href="https://example.com/" target="_blank" rel="noopener">',
    '<a href="/link/more.md#top" target="_blank" rel="noopener">',
    '<a target="_blank" rel="noopener">gone</a>',
    '<a href="#report">top</a>',
    '<a href="https://example.com/bare" target="_blank" rel="noopener">',
    '<div class="block" data-lines="7-9"><ul>',
    '<li data-lines="7-7">one</li>',
    '<li data-lines="8-9">two',
    '<div class="block" data-lines="11-13"><table>',
    '<div class="block" data-lines="16-16"><pre>',
  ]) assert.ok(page.includes(want), `the page lacks ${want}:\n${page}`);
  assert.ok(!page.includes('<script>'));
  // The source is there too, by its lines.
  assert.ok(page.includes('<td class="n" data-line="16">16</td><td class="c">code</td>'));
});

test('a notebook is its cells with what they printed and drew, and nothing a cell holds is HTML of the page', async () => {
  const nb = {
    nbformat: 4,
    cells: [
      { cell_type: 'markdown', id: 'intro', source: ['# Sales\n', '<b>raw</b> ![pasted](attachment:shot.png)'], attachments: { 'shot.png': { 'image/png': 'aGk=' } } },
      {
        cell_type: 'code', id: 'load', execution_count: 3, source: 'import pandas\ndf.head()',
        outputs: [
          { output_type: 'stream', name: 'stdout', text: ['loading <1>\n', '  5%\r 50%\r100%\n'] },
          { output_type: 'execute_result', data: { 'text/html': '<table><tr><td>1</td></tr></table><script>fetch("/")</script>', 'text/plain': '1' } },
          { output_type: 'display_data', data: { 'image/png': 'aGk=\n', 'text/plain': '<Figure>' } },
          { output_type: 'display_data', data: { 'application/vnd.jupyter.widget-view+json': {} } },
          { output_type: 'error', ename: 'ValueError', evalue: 'bad', traceback: ['\u001b[31mValueError\u001b[0m: bad'] },
        ],
      },
    ],
  };
  const page = await renderers.notebook.page({ text: async () => JSON.stringify(nb), resolve: () => null });
  for (const want of [
    '<section class="cell markdown" data-cell="1" data-cell-id="intro"><div class="label">[1] markdown</div>',
    '<div class="block" data-lines="1-1"><h1>Sales</h1>',
    '<img src="data:image/png;base64,aGk=" alt="pasted">',
    '<section class="cell code" data-cell="2" data-cell-id="load"><div class="label">[2] code · In [3]</div>',
    '<tr><td class="n" data-line="2">2</td><td class="c">df.head()</td></tr>',
    '<div class="output" data-output="1"><div class="label">output 1</div><pre class="stream stdout">loading &lt;1&gt;\n100%</pre>',
    '<iframe class="html" sandbox="allow-same-origin" srcdoc="',
    '<div class="output" data-output="3"><div class="label">output 3</div><img src="data:image/png;base64,aGk=" alt="">',
    'This output (application/vnd.jupyter.widget-view+json) is not shown here.',
    '<pre class="error">ValueError: bad</pre>',
  ]) assert.ok(page.includes(want), `the page lacks ${want}:\n${page}`);
  assert.ok(!page.includes('<b>raw</b>') && !page.includes('<script>') && !page.includes('id="L'));
  await assert.rejects(renderers.notebook.page({ text: async () => '{"nbformat":3}', resolve: () => null }), /nbformat 3 is not read/);
});

test('a kept file is served as what annone shows it as, and as nothing a browser would run or follow', () => {
  for (const [name, kind, type] of [
    ['notes.txt', 'text', 'text/plain; charset=utf-8'],
    ['page.html', 'text', 'text/plain; charset=utf-8'],
    ['report.md', 'markdown', 'text/plain; charset=utf-8'],
    ['work.ipynb', 'notebook', 'text/plain; charset=utf-8'],
    ['figure.PNG', 'image', 'image/png'],
    ['figure.svg', 'image', 'application/octet-stream'],
    ['paper.pdf', 'pdf', 'application/octet-stream'],
    ['demo.mp4', 'media', 'video/mp4'],
    ['talk.MP3', 'media', 'audio/mpeg'],
  ]) assert.equal(servedAs(name, kind), type, name);
});
