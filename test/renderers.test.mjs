// How the Viewer makes what it does: the kind a name tells, and the page
// made of a file, for the kinds whose page is text put together here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extension } from '../viewer/extension.js';
import { Viewer } from '../viewer/index.js';
import { renderers } from '../viewer/renderers/index.js';

const row = (n, text) => `<tr><td class="n" data-line="${n}"><button type="button" aria-label="Line ${n}">${n}</button></td><td class="c">${text}</td></tr>`;

test('the extension of a name is in lower case, with its dot, and is none where the name has none', () => {
  for (const [name, expected] of [
    ['notes.txt', '.txt'],
    ['figure.PNG', '.png'],
    ['archive.tar.gz', '.gz'],
    ['docs/v1.2/notes.md', '.md'],
    ['LICENSE', ''],
    ['dir.d/notes', ''],
  ]) assert.equal(extension(name), expected, name);
});

test('a kind is told by the name of a file, whatever its case, and a name that tells none is of the kind not shown', () => {
  for (const [name, expected] of [
    ['figure.PNG', 'image'],
    ['demo.mp4', 'media'],
    ['talk.MP3', 'media'],
    ['paper.pdf', 'pdf'],
    ['work.ipynb', 'notebook'],
    ['report.md', 'markdown'],
    ['notes.txt', 'text'],
    ['fix.patch', 'text'],
    ['short.html', 'text'],
    ['dir.d/notes', 'other'],
    ['LICENSE', 'other'],
    ['data.bin', 'other'],
  ]) assert.equal(Viewer.kindOf(name), expected, name);
});

test('a text is a row per line, escaped, with its empty lines and without a line for its final newline', async () => {
  const page = await renderers.text.page({ text: async () => 'first <b>line</b>\nsecond\n\nfourth\n' });
  assert.ok(page.includes(row(1, 'first &lt;b&gt;line&lt;/b&gt;')));
  assert.ok(page.includes(row(3, '')));
  assert.ok(page.includes(row(4, 'fourth')) && !page.includes('data-line="5"'));
});

test('a Markdown page says of each block and list item which source lines it came from, leaves raw HTML out, asks where the files it names are and sends links beside the page', async () => {
  const source = "# Report\n\n![plot](../figs/plot.png) and <https://example.com/> and [more](more.md#top) and [gone](nowhere.md) and [top](#report) and https://example.com/bare and [a program](vscode://open)\n\n<script>fetch('/')</script>\n\n- one\n- two\n  more\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```py\ncode\n```\n";
  const asked = [];
  const links = {
    resolveLink(path, type) {
      asked.push([path, type]);
      return path.startsWith('nowhere') ? undefined : `/${type}/${path}`;
    },
  };
  const page = await renderers.markdown.page({ text: async () => source, links });
  for (const want of [
    '<div class="block" data-lines="1-1"><h1>Report</h1>',
    '<div class="block" data-lines="3-3"><p><img src="/image/../figs/plot.png" alt="plot">',
    '<a href="https://example.com/" target="_blank" rel="noopener">',
    '<a href="/link/more.md#top" target="_blank" rel="noopener">',
    '<a target="_blank" rel="noopener">gone</a>',
    '<a href="#report">top</a>',
    '<a href="https://example.com/bare" target="_blank" rel="noopener">',
    '<a target="_blank" rel="noopener">a program</a>',
    '<div class="block" data-lines="7-9"><ul>',
    '<li data-lines="7-7">one</li>',
    '<li data-lines="8-9">two',
    '<div class="block" data-lines="11-13"><table>',
    '<div class="block" data-lines="16-16"><pre>',
  ]) assert.ok(page.includes(want), `the page lacks ${want}:\n${page}`);
  assert.ok(!page.includes('<script>'));
  // Only the files the page names are asked of the application.
  assert.deepEqual(asked, [['../figs/plot.png', 'image'], ['more.md#top', 'link'], ['nowhere.md', 'link']]);
  // The source is there too, by its lines.
  assert.ok(page.includes(row(16, 'code')));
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
  const links = { resolveLink: () => undefined };
  const page = await renderers.notebook.page({ text: async () => JSON.stringify(nb), links });
  for (const want of [
    '<section class="cell markdown" data-cell="1"><div class="label">[1] markdown</div><div class="source">',
    '<div class="block" data-lines="1-1"><h1>Sales</h1>',
    '<img src="data:image/png;base64,aGk=" alt="pasted">',
    '<section class="cell code" data-cell="2"><div class="label">[2] code · In [3]</div><div class="source">',
    row(2, 'df.head()'),
    // What a cell printed is lines, each to be pointed at; a figure, a
    // table and what is not shown are pointed at whole, by their label.
    '<div class="output" data-output="1"><div class="label">output 1</div><div class="stream stdout"><table class="text">' + row(1, 'loading &lt;1&gt;') + '\n' + row(2, '100%'),
    '<div class="output" data-output="2"><button type="button" class="label">output 2</button><iframe class="html" sandbox="allow-same-origin" srcdoc="',
    '<div class="output" data-output="3"><button type="button" class="label">output 3</button><img src="data:image/png;base64,aGk=" alt="">',
    '<div class="output" data-output="4"><button type="button" class="label">output 4</button><p class="other">This output (application/vnd.jupyter.widget-view+json) is not shown here.</p>',
    '<div class="output" data-output="5"><div class="label">output 5</div><div class="error"><table class="text">' + row(1, 'ValueError: bad'),
  ]) assert.ok(page.includes(want), `the page lacks ${want}:\n${page}`);
  assert.ok(!page.includes('<b>raw</b>') && !page.includes('<script>'));
  await assert.rejects(renderers.notebook.page({ text: async () => '{"nbformat":3}', links }), /nbformat 3 is not read/);
});
