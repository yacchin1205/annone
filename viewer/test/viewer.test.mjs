// What can be done with the Viewer, use case by use case, in a real
// browser. A test acts at one of the Viewer's two interfaces and looks at
// the other: what the human sees and does on the screen, and what passes
// between the Viewer and the application that uses it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { pdf, wav, webm } from '../../test/files.mjs';

const root = new URL('..', import.meta.url);
const pdfjs = new URL('.', import.meta.resolve('pdfjs-dist/package.json'));
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
let server, browser, origin;
const complaints = [];
// Where the tests are filmed for a human to watch: one film of them all, in
// one page, slowed so that they can follow, with what each test says as a
// caption.
const films = process.env.ANNONE_TEST_FILMS;
let film;

before(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    // The policy isotty's viewer is served under, with what a page that
    // holds the file itself needs added: its own images and frames.
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob:; font-src 'self'; media-src 'self' blob:; frame-src 'self'");
    if (path === '/') {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><meta charset="utf-8"><title>The application</title><link rel="stylesheet" href="/viewer.css"><link rel="stylesheet" href="/application.css"><body><p id="before">The application\'s own, above.</p><div id="place"></div><p id="after">The application\'s own, below.</p><script type="module" src="/application.js"></script>');
    } else if (path === '/application.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(readFileSync(new URL('test/application.js', root)));
    } else if (path === '/annone.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(readFileSync(new URL('dist/annone.js', root)));
    } else if (path === '/application.css') {
      res.setHeader('content-type', 'text/css');
      res.end('#place { height: 700px; } body:has(#caption) { padding-top: 3em; } #caption { position: fixed; left: 0; right: 0; top: 0; margin: 0; padding: .7em 1em; background: rgba(0, 0, 0, .85); color: #fff; font: 18px system-ui, sans-serif; z-index: 10; }');
    } else if (path === '/viewer.css') {
      res.setHeader('content-type', 'text/css');
      res.end(readFileSync(new URL('viewer.css', root)));
    } else if (path === '/figure.svg') {
      res.setHeader('content-type', 'image/svg+xml');
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><rect width="60" height="30" fill="#080"/></svg>');
    } else if (path.startsWith('/pdfjs/') && !path.includes('..')) {
      res.setHeader('content-type', types[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream');
      res.end(readFileSync(new URL(path.slice('/pdfjs/'.length), pdfjs)));
    } else {
      res.statusCode = path === '/favicon.ico' ? 204 : 404;
      res.end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.ANNONE_TEST_CHROME, args: ['--no-sandbox'], slowMo: films ? 400 : 0 });
  if (films) {
    rmSync(films, { recursive: true, force: true });
    mkdirSync(films, { recursive: true });
  }
});

after(async () => {
  if (film) {
    await film.context().close();
    renameSync(await film.video().path(), films + '/viewer.webm');
  }
  await browser.close();
  server.close();
});

const ALL = { commenting: true, resolving: true, copying: true };
const HASH = 'sha256:now';
const comment = (id, anchor, body, more = {}) => ({ id, time: '2026-12-29T09:00:00Z', fileHash: HASH, anchor, body, resolved: false, ...more });

// The application shows a file: what it gives the Viewer.
async function show(t, name, content, { type = 'application/octet-stream', kind, comments = [], permission = ALL, links = {} } = {}) {
  const page = film ?? await open();
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof window.show === 'function');
  if (films) await page.evaluate((title) => document.body.append(Object.assign(document.createElement('p'), { id: 'caption', textContent: title })), t.name);
  kind ??= await page.evaluate((n) => window.kindOf(n), name);
  await page.evaluate((given) => window.show(given), { name, base64: Buffer.from(content).toString('base64'), type, kind, hash: HASH, comments, permission, links });
  return page;
}

// A page of its own for a test, or the one page of the film.
async function open() {
  const size = { width: 1200, height: 900 };
  const context = await browser.newContext({ viewport: size, permissions: ['clipboard-read', 'clipboard-write'], ...(films ? { recordVideo: { dir: films, size } } : {}) });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') complaints.push(m.text()); });
  page.on('pageerror', (e) => complaints.push(e.message));
  page.on('dialog', (d) => { complaints.push(`a dialog opened: ${d.message()}`); d.dismiss(); });
  if (films) film = page;
  return page;
}

// The test is over. In a film its last screen stays a moment, to be seen.
async function shown(page) {
  if (films) await page.waitForTimeout(1500);
  else await page.context().close();
}

// What the Viewer sent the application, without the signals about a draft
// unless they are asked for.
const sent = (page, draft = false) => page.evaluate((d) => window.signals.filter((s) => d || s.signal !== 'draft'), draft);
const file = (page, name) => page.getByRole('article', { name });
const comments = (page) => page.getByRole('complementary', { name: 'Comments' });
const listed = (page) => comments(page).getByRole('listitem');
const composer = (page) => page.getByRole('form', { name: 'New comment' });
const line = (scope, n) => scope.getByRole('button', { name: `Line ${n}`, exact: true });
const seen = (locator) => locator.waitFor({ state: 'visible' });
const unseen = async (locator) => assert.equal(await locator.count(), 0);

async function write(page, body) {
  await composer(page).getByLabel('Your comment').fill(body);
  await composer(page).getByRole('button', { name: 'Save' }).click();
}

const near = (values, wanted) => values.every((v, i) => Math.abs(v - wanted[i]) < 0.01);

// Show the human a file

test('the human reads a text as it is written, and nothing in it runs', async (t) => {
  const page = await show(t, 'notes.html', 'first line\n<script>document.title = "ran"</script>\n\nlast line\n');
  await seen(page.getByText('notes.html', { exact: true }));
  const text = file(page, 'notes.html');
  await seen(text.getByText('first line', { exact: true }));
  await seen(text.getByText('<script>document.title = "ran"</script>', { exact: true }));
  await seen(text.getByText('last line', { exact: true }));
  await seen(line(text, 4));
  await unseen(line(text, 5));
  assert.equal(await page.title(), 'The application');
  await shown(page);
});

test('the human reads a Markdown file as a page, with the image and the link the application resolves, or as its source', async (t) => {
  const source = '# Report\n\nA paragraph\nover two lines.\n\n![a figure](figs/figure.svg)\n\n[the notes](notes.md) and [a site](https://example.com/) and [a program](vscode://open)\n\n<script>document.title = "ran"</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
  const page = await show(t, 'report.md', source, { links: { 'image figs/figure.svg': '/figure.svg', 'link notes.md': '/view/notes.md' } });
  const report = file(page, 'report.md');
  await seen(report.getByRole('heading', { name: 'Report' }));
  await seen(report.getByText('A paragraph over two lines.'));
  const figure = report.getByRole('img', { name: 'a figure' });
  await seen(figure);
  await page.waitForFunction(() => document.querySelector('img[alt="a figure"]').naturalWidth === 60);
  assert.equal(await report.getByRole('link', { name: 'the notes' }).getAttribute('href'), '/view/notes.md');
  assert.equal(await report.getByRole('link', { name: 'a site' }).getAttribute('href'), 'https://example.com/');
  await unseen(report.getByRole('link', { name: 'a program' }));
  await seen(report.getByRole('cell', { name: '2' }));
  assert.equal(await page.title(), 'The application');
  await page.getByRole('button', { name: 'Source' }).click();
  await seen(report.getByText('# Report', { exact: true }));
  await seen(report.getByText('![a figure](figs/figure.svg)', { exact: true }));
  await page.getByRole('button', { name: 'Page' }).click();
  await seen(report.getByRole('heading', { name: 'Report' }));
  await shown(page);
});

test('the human sees an image, at its own proportions', async (t) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#def"/><script>document.title = "ran"</script></svg>';
  const page = await show(t, 'figure.svg', svg, { type: 'image/svg+xml' });
  const picture = file(page, 'figure.svg').getByRole('img', { name: 'figure.svg' });
  await seen(picture);
  await page.waitForFunction(() => document.querySelector('img').naturalWidth === 400);
  const box = await picture.boundingBox();
  assert.ok(Math.abs(box.width / box.height - 2) < 0.01, JSON.stringify(box));
  assert.equal(await page.title(), 'The application');
  await shown(page);
});

test('the human sees the pages of a PDF drawn, and finds its text', async (t) => {
  const page = await show(t, 'paper.pdf', pdf('Hello annone'), { type: 'application/pdf' });
  const paper = file(page, 'paper.pdf');
  // A page drawn has ink on it: a canvas left blank has none.
  await page.waitForFunction(() => {
    const canvas = document.querySelector('article canvas');
    if (!canvas || !canvas.width) return false;
    // The page is read from a copy made for reading, as the browser asks.
    const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
    const context = copy.getContext('2d', { willReadFrequently: true });
    context.drawImage(canvas, 0, 0);
    const pixels = context.getImageData(0, 0, copy.width, copy.height).data;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128 && pixels[i + 3] > 0) return true;
    return false;
  });
  await seen(paper.locator('canvas'));
  await page.getByLabel('Find in the PDF').fill('annone');
  await page.getByLabel('Find in the PDF').press('Enter');
  await seen(page.getByText('1 / 1', { exact: true }));
  await shown(page);
});

test('the human can play a video', async (t) => {
  const page = await show(t, 'demo.webm', webm(), { type: 'video/webm' });
  const video = file(page, 'demo.webm').getByLabel('demo.webm');
  await seen(video);
  await page.waitForFunction(() => document.querySelector('video').videoWidth === 160 && document.querySelector('video').readyState >= 2);
  const box = await video.boundingBox();
  assert.ok(Math.abs(box.width / box.height - 16 / 9) < 0.01, JSON.stringify(box));
  await shown(page);
});

test('the human can play a sound', async (t) => {
  const page = await show(t, 'talk.wav', wav(), { type: 'audio/wav' });
  const sound = file(page, 'talk.wav').getByLabel('talk.wav');
  await seen(sound);
  await page.waitForFunction(() => document.querySelector('audio').duration === 1);
  await shown(page);
});

const notebook = JSON.stringify({
  nbformat: 4,
  cells: [
    { cell_type: 'markdown', source: ['# Heading\n', '\n', 'Some text.'] },
    {
      cell_type: 'code', execution_count: 3, source: 'x = 1\nprint(x)',
      outputs: [
        { output_type: 'stream', name: 'stdout', text: '\u001b[31mone\u001b[0m\ntwo\nthree\n' },
        { output_type: 'execute_result', data: { 'text/html': '<table><tr><td>in a table</td></tr></table><script>parent.document.title = "ran"</script>', 'text/plain': 'plain' } },
        { output_type: 'display_data', data: { 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#800"/></svg>' } },
      ],
    },
  ],
});

test('the human reads a notebook: its cells, what they printed, and the tables and figures they made', async (t) => {
  const page = await show(t, 'work.ipynb', notebook);
  const work = file(page, 'work.ipynb');
  await seen(work.getByRole('heading', { name: 'Heading' }));
  await seen(work.getByText('Some text.', { exact: true }));
  await seen(work.getByText('print(x)', { exact: true }));
  await seen(work.getByText('one', { exact: true }));
  await seen(work.getByText('three', { exact: true }));
  await seen(work.frameLocator('iframe').getByText('in a table'));
  await page.waitForFunction(() => document.querySelector('.output img').naturalWidth === 40);
  assert.equal(await page.title(), 'The application');
  await shown(page);
});

test('the human is told that a file of no kind the Viewer shows is not shown', async (t) => {
  const page = await show(t, 'data.bin', Buffer.from([0, 1, 2, 3, 0, 255]));
  await seen(page.getByText('data.bin', { exact: true }));
  await seen(file(page, 'data.bin').getByText('This file is not shown here. Comment on it as a whole.'));
  await shown(page);
});

test('the application says what a file is shown as, whatever its name', async (t) => {
  const page = await show(t, 'LICENSE', 'MIT License\n', { kind: 'text' });
  await seen(file(page, 'LICENSE').getByText('MIT License', { exact: true }));
  await shown(page);
});

test('the Viewer is in the place the application gave it, as high as that place, and leaves the rest of the page alone', async (t) => {
  const long = Array.from({ length: 300 }, (_, i) => 'line ' + (i + 1)).join('\n');
  const page = await show(t, 'long.txt', long);
  await seen(page.getByText("The application's own, above."));
  await seen(page.getByText("The application's own, below."));
  const place = await page.locator('#place').boundingBox();
  const viewer = await page.locator('#place > *').boundingBox();
  assert.deepEqual(viewer, place);
  assert.equal(place.height, 700);
  await page.evaluate(() => window.viewer.destroy());
  assert.equal(await page.locator('#place').innerHTML(), '');
  await shown(page);
});

test('the application puts a control of its own among the tools of the Viewer, and it is the application that the human then reaches', async (t) => {
  const page = await show(t, 'report.md', '# Report\n');
  await page.evaluate(() => window.addTool('Wider'));
  const own = page.getByRole('button', { name: 'Wider' });
  await seen(own);
  const [beside, name] = await Promise.all([page.getByRole('button', { name: 'Source' }).boundingBox(), page.getByText('report.md', { exact: true }).boundingBox()]);
  const box = await own.boundingBox();
  assert.ok(Math.abs(box.y - beside.y) < 4 && box.x > beside.x && box.y < name.y + name.height, `it is in the row of the Viewer's own tools, after them: ${JSON.stringify({ box, beside })}`);
  await own.click();
  await seen(page.getByRole('button', { name: 'Wider, pressed' }));
  assert.deepEqual(await sent(page, true), []);
  await shown(page);
});

// Point at places in the file and comment on them

test('the human comments on a line and on a range of lines of a text, and changes and removes what they said', async (t) => {
  const page = await show(t, 'notes.txt', 'one\ntwo\nthree\nfour\n');
  const text = file(page, 'notes.txt');
  await line(text, 2).click();
  await line(text, 3).click({ modifiers: ['Shift'] });
  await seen(composer(page).getByText('Comment on lines 2–3'));
  await write(page, 'these two');
  assert.deepEqual(await sent(page), [{ signal: 'addition', anchor: { lines: [2, 3] }, body: 'these two' }]);
  const said = listed(page);
  await seen(said.getByText('these two', { exact: true }));
  await seen(said.getByRole('button', { name: /^lines 2–3 · / }));
  await unseen(composer(page));

  await said.getByRole('button', { name: 'Edit' }).click();
  await said.getByLabel('Comment').fill('these two, I mean');
  await said.getByRole('button', { name: 'Save' }).click();
  await seen(said.getByText('these two, I mean', { exact: true }));
  assert.deepEqual((await sent(page)).at(-1), { signal: 'revision', id: 'c1', body: 'these two, I mean' });

  await said.getByRole('button', { name: 'Delete' }).click();
  await said.getByRole('button', { name: 'Keep it' }).click();
  await seen(said.getByText('these two, I mean', { exact: true }));
  assert.equal((await sent(page)).length, 2);
  await said.getByRole('button', { name: 'Delete' }).click();
  await said.getByRole('button', { name: 'Delete it' }).click();
  await unseen(listed(page));
  assert.deepEqual((await sent(page)).at(-1), { signal: 'removal', id: 'c1' });
  await shown(page);
});

test('the human comments on a block of a Markdown page, which is lines of its source', async (t) => {
  const page = await show(t, 'report.md', '# Title\n\nA paragraph\nover two lines.\n\n- one\n- two\n');
  const report = file(page, 'report.md');
  await report.getByText('A paragraph over two lines.').click();
  await seen(composer(page).getByText('Comment on lines 3–4'));
  await write(page, 'on the paragraph');
  await report.getByText('two', { exact: true }).click();
  await write(page, 'on the item');
  assert.deepEqual(await sent(page), [
    { signal: 'addition', anchor: { lines: [3, 4] }, body: 'on the paragraph' },
    { signal: 'addition', anchor: { lines: [7, 7] }, body: 'on the item' },
  ]);
  await shown(page);
});

test('the human comments on a spot and on an area of an image', async (t) => {
  const page = await show(t, 'figure.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#def"/></svg>', { type: 'image/svg+xml' });
  const picture = file(page, 'figure.svg').getByRole('img', { name: 'figure.svg' });
  await page.waitForFunction(() => document.querySelector('img').naturalWidth === 400);
  const box = await picture.boundingBox();
  await page.mouse.click(box.x + box.width / 4, box.y + box.height / 2);
  await seen(composer(page).getByText('Comment on at (25%, 50%)'));
  await write(page, 'here');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.6);
  await page.mouse.up();
  await write(page, 'this part');
  // The mouse is on a whole pixel, so the fractions are near, not exact.
  const [spot, area] = await sent(page);
  assert.deepEqual(Object.keys(spot.anchor), ['point']);
  assert.ok(near(spot.anchor.point, [0.25, 0.5]), JSON.stringify(spot));
  assert.deepEqual(Object.keys(area.anchor), ['rect']);
  assert.ok(near(area.anchor.rect, [0.5, 0.2, 0.4, 0.4]), JSON.stringify(area));
  await seen(listed(page).getByRole('button', { name: /^area at \(50%, 20%\) 40% × 40% · / }));
  await shown(page);
});

test('the human comments on an area of a page of a PDF, and the text under it is quoted', async (t) => {
  const page = await show(t, 'paper.pdf', pdf('Hello annone'), { type: 'application/pdf' });
  const drawing = file(page, 'paper.pdf').locator('canvas');
  await seen(drawing);
  const box = await drawing.boundingBox();
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.6);
  await page.mouse.up();
  await write(page, 'this sentence');
  const [made] = await sent(page);
  assert.deepEqual(Object.keys(made.anchor), ['page', 'rect', 'quote']);
  assert.equal(made.anchor.page, 1);
  assert.ok(near(made.anchor.rect, [0.05, 0.2, 0.9, 0.4]), JSON.stringify(made));
  assert.equal(made.anchor.quote, 'Hello annone');
  await seen(listed(page).getByRole('button', { name: /^page 1, area at \(5%, 20%\) 90% × 40%: “Hello annone” · / }));
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.9);
  await write(page, 'this corner');
  const spot = (await sent(page)).at(-1);
  assert.deepEqual(Object.keys(spot.anchor), ['page', 'point']);
  assert.ok(near(spot.anchor.point, [0.5, 0.9]), JSON.stringify(spot));
  await shown(page);
});

test('the human comments on the moment a video is paused at, and goes back to it', async (t) => {
  const page = await show(t, 'demo.webm', webm(), { type: 'video/webm' });
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  const seek = (to) => page.evaluate((time) => new Promise((done) => {
    const media = document.querySelector('video');
    media.addEventListener('seeked', done, { once: true });
    media.currentTime = time;
  }), to);
  await seek(1.5);
  await seen(composer(page).getByText('Comment on at 0:01.5'));
  await write(page, 'this frame');
  assert.deepEqual(await sent(page), [{ signal: 'addition', anchor: { time: 1.5 }, body: 'this frame' }]);
  await seek(0.2);
  await composer(page).getByRole('button', { name: 'Cancel' }).click();
  await listed(page).getByRole('button', { name: /^at 0:01\.5 · / }).click();
  await page.waitForFunction(() => document.querySelector('video').currentTime === 1.5);
  await shown(page);
});

test('the human comments on a moment of a sound', async (t) => {
  const page = await show(t, 'talk.wav', wav(), { type: 'audio/wav' });
  await page.waitForFunction(() => document.querySelector('audio').duration === 1);
  await page.evaluate(() => new Promise((done) => {
    const media = document.querySelector('audio');
    media.addEventListener('seeked', done, { once: true });
    media.currentTime = 0.5;
  }));
  await seen(composer(page).getByText('Comment on at 0:00.5'));
  await write(page, 'a click here');
  assert.deepEqual(await sent(page), [{ signal: 'addition', anchor: { time: 0.5 }, body: 'a click here' }]);
  await shown(page);
});

test('the human comments on a line of a cell, on a line of what it printed, and on a table or a figure it made', async (t) => {
  const page = await show(t, 'work.ipynb', notebook);
  const work = file(page, 'work.ipynb');
  await work.getByText('Some text.', { exact: true }).click();
  await write(page, 'this paragraph');
  // The second line of the code, and then of what the cell printed: each
  // has a line 2 of its own.
  await line(work, 2).nth(0).click();
  await seen(composer(page).getByText('Comment on cell 2, line 2'));
  await write(page, 'this call');
  await line(work, 2).nth(1).click();
  await line(work, 3).click({ modifiers: ['Shift'] });
  await seen(composer(page).getByText('Comment on cell 2, output 1, lines 2–3'));
  await write(page, 'these lines');
  await work.getByRole('button', { name: 'output 2' }).click();
  await write(page, 'this table');
  await work.getByRole('button', { name: 'output 3' }).click();
  await write(page, 'this figure');
  assert.deepEqual(await sent(page), [
    { signal: 'addition', anchor: { cell: 1, part: 'source', lines: [3, 3] }, body: 'this paragraph' },
    { signal: 'addition', anchor: { cell: 2, part: 'source', lines: [2, 2] }, body: 'this call' },
    { signal: 'addition', anchor: { cell: 2, part: 'output', output: 1, lines: [2, 3] }, body: 'these lines' },
    { signal: 'addition', anchor: { cell: 2, part: 'output', output: 2 }, body: 'this table' },
    { signal: 'addition', anchor: { cell: 2, part: 'output', output: 3 }, body: 'this figure' },
  ]);
  // A cell as a whole, and what a cell printed as a whole, take none.
  await unseen(work.getByRole('button', { name: 'output 1' }));
  await unseen(work.getByRole('button', { name: /In \[3\]/ }));
  await shown(page);
});

test('the human comments on a file that is not shown as a whole', async (t) => {
  const page = await show(t, 'data.bin', Buffer.from([0, 1, 2]));
  await seen(composer(page).getByText('Comment on the whole file'));
  await write(page, 'the whole of it');
  assert.deepEqual(await sent(page), [{ signal: 'addition', anchor: {}, body: 'the whole of it' }]);
  await seen(composer(page));
  await shown(page);
});

test('the application learns when the human has words not saved yet, and when no longer', async (t) => {
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: [comment('a', { lines: [1, 1] }, 'first')] });
  const text = file(page, 'notes.txt');
  const drafts = async () => (await sent(page, true)).filter((s) => s.signal === 'draft').map((s) => s.present);
  await line(text, 2).click();
  assert.deepEqual(await drafts(), [], 'a place pointed at, with nothing written yet');
  await composer(page).getByLabel('Your comment').fill('half a thought');
  assert.deepEqual(await drafts(), [true]);
  await composer(page).getByRole('button', { name: 'Cancel' }).click();
  assert.deepEqual(await drafts(), [true, false]);
  await listed(page).getByRole('button', { name: 'Edit' }).click();
  assert.deepEqual(await drafts(), [true, false, true]);
  await listed(page).getByRole('button', { name: 'Cancel' }).click();
  assert.deepEqual(await drafts(), [true, false, true, false]);
  await shown(page);
});

test('the human goes back to the place of a comment', async (t) => {
  const long = Array.from({ length: 300 }, (_, i) => 'line ' + (i + 1)).join('\n');
  const page = await show(t, 'long.txt', long, { comments: [comment('a', { lines: [250, 250] }, 'far down')] });
  const far = file(page, 'long.txt').getByText('line 250', { exact: true });
  assert.equal(await far.evaluate((el) => el.getBoundingClientRect().top > innerHeight), true);
  await listed(page).getByRole('button', { name: /^line 250 · / }).click();
  await page.waitForFunction(() => {
    const pane = document.querySelector('article').getBoundingClientRect();
    const row = Array.from(document.querySelectorAll('td')).find((td) => td.textContent === 'line 250').getBoundingClientRect();
    return row.top >= pane.top && row.bottom <= pane.bottom;
  });
  await shown(page);
});

test('what the human is writing is kept when the application gives the comments anew', async (t) => {
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: [comment('a', { lines: [1, 1] }, 'first')] });
  await line(file(page, 'notes.txt'), 2).click();
  await composer(page).getByLabel('Your comment').fill('being written');
  await page.evaluate(() => window.viewer.setComments([...window.kept(), { id: 'b', time: '2026-12-30T11:00:00Z', fileHash: 'sha256:now', anchor: { lines: [2, 2] }, body: 'from elsewhere', resolved: false }]));
  await seen(listed(page).getByText('from elsewhere', { exact: true }));
  assert.equal(await composer(page).getByLabel('Your comment').inputValue(), 'being written');
  await shown(page);
});

// Tell the human which comments the file has changed since

test('the human is told which comments were made on the file before it changed', async (t) => {
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: [
    comment('a', { lines: [1, 1] }, 'made before the file changed', { fileHash: 'sha256:before' }),
    comment('b', { lines: [2, 2] }, 'made on the file as it is'),
  ] });
  const before = listed(page).filter({ hasText: 'made before the file changed' });
  const now = listed(page).filter({ hasText: 'made on the file as it is' });
  await seen(before.getByText('file changed since'));
  await seen(now.getByText('made on the file as it is'));
  await unseen(now.getByText('file changed since'));
  await shown(page);
});

// Decide what else the human may do there

test('the human does only what the application permits, also when that changes while the file is shown', async (t) => {
  const given = [comment('a', { lines: [1, 1] }, 'first')];
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: given, permission: { commenting: false, resolving: false, copying: false } });
  const text = file(page, 'notes.txt');
  await seen(listed(page).getByText('first', { exact: true }));
  await line(text, 2).click();
  await unseen(composer(page));
  await unseen(listed(page).getByRole('button', { name: 'Edit' }));
  await unseen(listed(page).getByRole('button', { name: 'Delete' }));
  await unseen(listed(page).getByRole('checkbox'));
  await unseen(page.getByRole('button', { name: 'Copy file' }));

  await page.evaluate(() => window.viewer.setPermission({ commenting: true, resolving: false, copying: false }));
  await line(text, 2).click();
  await composer(page).getByLabel('Your comment').fill('half a thought');
  await seen(listed(page).getByRole('button', { name: 'Edit' }));
  await unseen(listed(page).getByRole('checkbox'));

  await page.evaluate(() => window.viewer.setPermission({ commenting: false, resolving: true, copying: true }));
  await unseen(composer(page));
  await unseen(listed(page).getByRole('button', { name: 'Edit' }));
  await seen(listed(page).getByRole('checkbox', { name: 'resolved' }));
  await seen(page.getByRole('button', { name: 'Copy file' }));
  assert.deepEqual(await sent(page, true), [{ signal: 'draft', present: true }, { signal: 'draft', present: false }]);
  await shown(page);
});

// Mark a comment resolved

test('the human marks a comment resolved, on a file that has changed since, and takes that back', async (t) => {
  const given = [comment('a', { lines: [1, 1] }, 'fix this', { fileHash: 'sha256:before' }), comment('b', { lines: [2, 2] }, 'and this', { resolved: true })];
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: given });
  const first = listed(page).filter({ hasText: 'fix this' });
  const second = listed(page).filter({ hasText: 'and this' });
  await seen(first.getByText('file changed since'));
  assert.equal(await first.getByRole('checkbox', { name: 'resolved' }).isChecked(), false);
  assert.equal(await second.getByRole('checkbox', { name: 'resolved' }).isChecked(), true);
  await first.getByRole('checkbox', { name: 'resolved' }).check();
  assert.deepEqual(await sent(page), [{ signal: 'resolution', id: 'a', resolved: true }]);
  assert.equal(await first.getByRole('checkbox', { name: 'resolved' }).isChecked(), true);
  await second.getByRole('checkbox', { name: 'resolved' }).uncheck();
  assert.deepEqual((await sent(page)).at(-1), { signal: 'resolution', id: 'b', resolved: false });
  assert.equal(await second.getByRole('checkbox', { name: 'resolved' }).isChecked(), false);
  await shown(page);
});

// Copy the file

test('the human copies the file as it is, and what they select of it with its empty lines', async (t) => {
  const page = await show(t, 'notes.txt', 'one\n\nthree <b>\n');
  await page.getByRole('button', { name: 'Copy file' }).click();
  await seen(page.getByRole('button', { name: 'Copied' }));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'one\n\nthree <b>\n');
  await page.evaluate(() => {
    const cells = Array.from(document.querySelectorAll('article td')).filter((td) => !td.querySelector('button'));
    const range = document.createRange();
    range.setStart(cells[0].firstChild, 1);
    range.setEnd(cells[2].firstChild, 5);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.press('Control+C');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'ne\n\nthree');
  await shown(page);
});

test('the browser complained of nothing but the script it kept from running', () => {
  const kept = "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.";
  assert.deepEqual(complaints.filter((c) => c !== kept), []);
});
