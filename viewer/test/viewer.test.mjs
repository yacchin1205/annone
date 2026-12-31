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
import { bracket, pdf, wav, webm } from '../../test/files.mjs';
import { sameAsDrawn, drawnNow } from '../../test/as-drawn.mjs';
import { digest, keyPair, proof, sealing, secret, TO_DEVICE, TO_VIEW } from '../sealing.js';

const root = new URL('..', import.meta.url);
const pdfjs = new URL('.', import.meta.resolve('pdfjs-dist/package.json'));
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
let server, browser, origin;
// The review tool's part, played here: it keeps what a view and a device
// leave for each other, and lets a device join by the token good now.
const pairings = new Map();
async function reviewTool(req, res, path) {
  const [id, what, way] = path.split('/');
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const end = (status, type, content) => { res.statusCode = status; if (type) res.setHeader('content-type', type); res.end(content); };
  if (what === undefined && req.method === 'PUT') {
    pairings.set(id, { ...pairings.get(id), token: JSON.parse(body).token, before: pairings.get(id)?.token, pictures: pairings.get(id)?.pictures ?? {} });
    return end(204);
  }
  const pairing = pairings.get(id);
  if (!pairing) return end(404);
  if (what === undefined && req.method === 'DELETE') {
    pairings.delete(id);
    return end(204);
  }
  if (what === 'device' && req.method === 'POST') {
    const joining = JSON.parse(body);
    if (pairing.device) return end(409);
    if (![pairing.token, pairing.before].includes(await digest(joining.token))) return end(410);
    pairing.device = { key: joining.key, proof: joining.proof };
    return end(204);
  }
  if (what === 'device') return pairing.device ? end(200, 'application/json', JSON.stringify(pairing.device)) : end(204);
  if (req.method === 'PUT') {
    pairing.pictures[way] = body;
    return end(204);
  }
  const sealed = pairing.pictures[way];
  delete pairing.pictures[way];
  return sealed ? end(200, 'application/octet-stream', sealed) : end(204);
}
const complaints = [];
// What was asked of the server that a file names and no page is to load.
const asked = [];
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
    if (path.startsWith('/review/pairings/')) {
      reviewTool(req, res, path.slice('/review/pairings/'.length));
    } else if (path === '/') {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><meta charset="utf-8"><title>The application</title><link rel="stylesheet" href="/viewer.css"><link rel="stylesheet" href="/application.css"><body><p id="before">The application\'s own, above.</p><div id="place"></div><p id="after">The application\'s own, below.</p><script type="module" src="/application.js"></script>');
    } else if (path === '/application.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(readFileSync(new URL('test/application.js', root)));
    } else if (path === '/annone.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(readFileSync(new URL('dist/annone.js', root)));
    } else if (path === '/model.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(readFileSync(new URL('dist/model.js', root)));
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
      if (path.startsWith('/elsewhere/')) asked.push(path);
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

const ALL = { commenting: true, resolving: true, copying: true, handwriting: true };
const HASH = 'sha256:now';
const comment = (id, anchor, body, more = {}) => ({ id, time: '2026-12-29T09:00:00Z', fileHash: HASH, anchor, body, resolved: false, ...more });

// The application shows a file: what it gives the Viewer.
async function show(t, name, content, { type = 'application/octet-stream', kind, comments = [], permission = ALL, links = {}, dense = false } = {}) {
  // A screen of fine pixels is one of its own, and is not in the film.
  const page = dense ? await open(2) : film ?? await open();
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof window.show === 'function');
  if (films) await page.evaluate((title) => document.body.append(Object.assign(document.createElement('p'), { id: 'caption', textContent: title })), t.name);
  kind ??= await page.evaluate((n) => window.kindOf(n), name);
  await page.evaluate((given) => window.show(given), { name, base64: Buffer.from(content).toString('base64'), type, kind, hash: HASH, comments, permission, links });
  return page;
}

// A page of its own for a test, or the one page of the film.
async function open(pixels = 1) {
  const size = { width: 1200, height: 900 };
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: pixels, permissions: ['clipboard-read', 'clipboard-write'], ...(films && pixels === 1 ? { recordVideo: { dir: films, size } } : {}) });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') complaints.push(m.text()); });
  page.on('pageerror', (e) => complaints.push(e.message));
  page.on('dialog', (d) => { complaints.push(`a dialog opened: ${d.message()}`); d.dismiss(); });
  if (films && pixels === 1) film = page;
  return page;
}

// The test is over. In a film its last screen stays a moment, to be seen.
async function shown(page) {
  if (films) await page.waitForTimeout(1500);
  else await page.context().close();
}

// What the Viewer sent the application, without the signals about a draft
// unless they are asked for.
const sent = (page, draft = false) => page.evaluate((d) => window.signals.filter((s) => d || s.signal !== 'unsavedCommentChanged'), draft);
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
  assert.deepEqual(await sent(page), [{ signal: 'commentAdded', anchor: { lines: [2, 3] }, body: 'these two' }]);
  const said = listed(page);
  await seen(said.getByText('these two', { exact: true }));
  await seen(said.getByRole('button', { name: /^lines 2–3 · / }));
  await unseen(composer(page));

  await said.getByRole('button', { name: 'Edit' }).click();
  await said.getByLabel('Comment').fill('these two, I mean');
  await said.getByRole('button', { name: 'Save' }).click();
  await seen(said.getByText('these two, I mean', { exact: true }));
  assert.deepEqual((await sent(page)).at(-1), { signal: 'commentRevised', id: 'c1', body: 'these two, I mean' });

  await said.getByRole('button', { name: 'Delete' }).click();
  await said.getByRole('button', { name: 'Keep it' }).click();
  await seen(said.getByText('these two, I mean', { exact: true }));
  assert.equal((await sent(page)).length, 2);
  await said.getByRole('button', { name: 'Delete' }).click();
  await said.getByRole('button', { name: 'Delete it' }).click();
  await unseen(listed(page));
  assert.deepEqual((await sent(page)).at(-1), { signal: 'commentRemoved', id: 'c1' });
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
    { signal: 'commentAdded', anchor: { lines: [3, 4] }, body: 'on the paragraph' },
    { signal: 'commentAdded', anchor: { lines: [7, 7] }, body: 'on the item' },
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
  assert.deepEqual(await sent(page), [{ signal: 'commentAdded', anchor: { time: 1.5 }, body: 'this frame' }]);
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
  assert.deepEqual(await sent(page), [{ signal: 'commentAdded', anchor: { time: 0.5 }, body: 'a click here' }]);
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
    { signal: 'commentAdded', anchor: { cell: 1, part: 'source', lines: [3, 3] }, body: 'this paragraph' },
    { signal: 'commentAdded', anchor: { cell: 2, part: 'source', lines: [2, 2] }, body: 'this call' },
    { signal: 'commentAdded', anchor: { cell: 2, part: 'output', output: 1, lines: [2, 3] }, body: 'these lines' },
    { signal: 'commentAdded', anchor: { cell: 2, part: 'output', output: 2 }, body: 'this table' },
    { signal: 'commentAdded', anchor: { cell: 2, part: 'output', output: 3 }, body: 'this figure' },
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
  assert.deepEqual(await sent(page), [{ signal: 'commentAdded', anchor: {}, body: 'the whole of it' }]);
  await seen(composer(page));
  await shown(page);
});

test('the application learns when the human has words not saved yet, and when no longer', async (t) => {
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: [comment('a', { lines: [1, 1] }, 'first')] });
  const text = file(page, 'notes.txt');
  const drafts = async () => (await sent(page, true)).filter((s) => s.signal === 'unsavedCommentChanged').map((s) => s.present);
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
  const page = await show(t, 'notes.txt', 'one\ntwo\n', { comments: given, permission: { commenting: false, resolving: false, copying: false, handwriting: false } });
  const text = file(page, 'notes.txt');
  await seen(listed(page).getByText('first', { exact: true }));
  await line(text, 2).click();
  await unseen(composer(page));
  await unseen(listed(page).getByRole('button', { name: 'Edit' }));
  await unseen(listed(page).getByRole('button', { name: 'Delete' }));
  await unseen(listed(page).getByRole('checkbox'));
  await unseen(page.getByRole('button', { name: 'Copy file' }));

  await page.evaluate(() => window.viewer.setPermission({ commenting: true, resolving: false, copying: false, handwriting: false }));
  await line(text, 2).click();
  await composer(page).getByLabel('Your comment').fill('half a thought');
  await seen(listed(page).getByRole('button', { name: 'Edit' }));
  await unseen(listed(page).getByRole('checkbox'));

  await page.evaluate(() => window.viewer.setPermission({ commenting: false, resolving: true, copying: true, handwriting: false }));
  await unseen(composer(page));
  await unseen(listed(page).getByRole('button', { name: 'Edit' }));
  await seen(listed(page).getByRole('checkbox', { name: 'resolved' }));
  await seen(page.getByRole('button', { name: 'Copy file' }));
  assert.deepEqual(await sent(page, true), [{ signal: 'unsavedCommentChanged', present: true }, { signal: 'unsavedCommentChanged', present: false }]);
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
  assert.deepEqual(await sent(page), [{ signal: 'commentResolved', id: 'a', resolved: true }]);
  assert.equal(await first.getByRole('checkbox', { name: 'resolved' }).isChecked(), true);
  await second.getByRole('checkbox', { name: 'resolved' }).uncheck();
  assert.deepEqual((await sent(page)).at(-1), { signal: 'commentResolved', id: 'b', resolved: false });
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

// The device a human writes on, played here: it joins by an address as a
// device does, with what it and the view really share to seal and open.
async function device(address) {
  const at = new URL(address);
  const { s: id, t: token, a: auth, k: viewKey } = Object.fromEntries(new URLSearchParams(at.hash.slice(1)));
  const holds = secret(16);
  const keys = await keyPair();
  const ask = (method, path, body) => fetch(`${at.origin}/review/pairings/${id}/${path}`, { method, headers: { authorization: `Bearer ${holds}` }, body });
  const joined = await ask('POST', 'device', JSON.stringify({ token, key: keys.publicKey, proof: await proof(auth, keys.publicKey) }));
  if (joined.status !== 204) return { joined: joined.status };
  const seals = await sealing(keys.privateKey, viewKey, id);
  return {
    id,
    joined: joined.status,
    // What the view hands the device, once it is there.
    async handed() {
      for (;;) {
        const sealed = await ask('GET', `pictures/${TO_DEVICE}`);
        if (sealed.status === 200) return seals.open(TO_DEVICE, await sealed.arrayBuffer());
        await new Promise((done) => setTimeout(done, 200));
      }
    },
    write: async (picture) => ask('PUT', `pictures/${TO_VIEW}`, await seals.seal(TO_VIEW, picture)),
  };
}

const told = async (page, signal, count = 1) => {
  await page.waitForFunction(([name, n]) => window.signals.filter((s) => s.signal === name).length >= n, [signal, count], { timeout: 30000 });
  return (await sent(page)).filter((s) => s.signal === signal);
};
const byHand = (page) => page.getByRole('complementary', { name: 'Writing by hand' });
// The human says that the device that read the code is theirs.
const accept = (page) => byHand(page).getByRole('button', { name: 'Send to this device' }).click();
// The address the human's device reads as a code, taken here as the link
// beside it.
const address = (page) => byHand(page).getByRole('link', { name: 'Or open the page to write on in this browser' }).getAttribute('href');

test('the human gets a short-lived address of the review tool, and the device that joins by it is handed a sheet of the text from where they are', async (t) => {
  const page = await show(t, 'long.txt', Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join('\n') + '\n');
  const long = file(page, 'long.txt');
  await page.getByRole('button', { name: 'Write by hand' }).click();
  await seen(byHand(page).getByRole('img', { name: 'The code for the device to read' }));
  // The human is told how long the code stays.
  await seen(byHand(page).getByText(/^Expires in \d+ s$/));
  const first = await address(page);
  assert.ok(first.startsWith(origin + '/write#'), first);
  // An address is good for a little while: the next one takes its place,
  // and the one read just before that still lets the device in, which is
  // opening the page meanwhile.
  const next = async (before) => {
    await page.waitForFunction((was) => document.querySelector('aside.hand a').href !== was, before, { timeout: 30000 });
    return address(page);
  };
  const second = await next(first);
  const third = await next(second);
  assert.equal((await device(first)).joined, 410, 'an address of two before');
  const tablet = await device(second);
  assert.equal(tablet.joined, 204, 'the address of just before');
  assert.equal((await device(third)).joined, 409, 'an address once a device has joined');
  // The device has nothing until the human says it is theirs: they show
  // the part to write on, and send it.
  await seen(byHand(page).getByText('A device has read the code.'));
  await line(long, 300).scrollIntoViewIfNeeded();
  await seen(line(long, 300));
  assert.equal(pairings.get(tablet.id).pictures.device, undefined, 'nothing is handed before the human says so');
  const saw = await drawnNow(page, long, long);
  await accept(page);
  await seen(byHand(page).getByText('Your device has the part of the file to write on.'));

  // What the device is handed is a picture of the file from where the
  // window begins, a sheet's worth of it: here from the lines the human
  // scrolled to, and on beyond what the window shows.
  const handed = await tablet.handed();
  assert.equal(handed.type, 'image/png');
  await sameAsDrawn(page, handed, saw);
  const [seenAs, drawn] = await page.evaluate(async (bytes) => {
    const picture = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const content = document.querySelector('#place article');
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const c = canvas.getContext('2d');
    c.drawImage(picture, 0, 0);
    const pixels = c.getImageData(0, 0, picture.width, picture.height).data;
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128) dark += 1;
    return [[picture.width, picture.height, content.clientWidth, content.clientHeight], dark];
  }, Array.from(new Uint8Array(await handed.arrayBuffer())));
  const [wide, high, across, down] = seenAs;
  assert.equal(wide, across, 'as wide as the text is shown');
  assert.ok(Math.abs(high - across * Math.SQRT2) <= 1 && high > down, `as high as a sheet that wide, which is more than the window shows: ${high}, and the window ${down}`);
  assert.ok(drawn > 500, `the picture shows the text: ${drawn} dark pixels`);
  await shown(page);
});

test('the device is handed a table a notebook printed with the figure beside it, and nothing the table names is loaded for that', async (t) => {
  // A figure the frame shows, and an image it keeps from loading.
  const figure = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>');
  const printed = `<table><tr><td>in a table</td></tr></table><img src="${figure}"><img src="/elsewhere/image.png">`;
  const page = await show(t, 'work.ipynb', JSON.stringify({ nbformat: 4, cells: [{ cell_type: 'code', execution_count: 1, source: 'table', outputs: [{ output_type: 'execute_result', data: { 'text/html': printed } }] }] }));
  await seen(page.frameLocator('iframe.html').getByText('in a table'));
  await page.getByRole('button', { name: 'Write by hand' }).click();
  const tablet = await device(await address(page));
  await accept(page);
  const handed = await tablet.handed();
  const dark = await page.evaluate(async (bytes) => {
    const picture = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const c = canvas.getContext('2d');
    c.drawImage(picture, 0, 0);
    const pixels = c.getImageData(0, 0, picture.width, picture.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 40 && pixels[i + 1] < 40 && pixels[i + 2] < 40) count += 1;
    return count;
  }, Array.from(new Uint8Array(await handed.arrayBuffer())));
  assert.ok(dark > 200 * 100 * 0.8, `the picture shows the figure beside the table: ${dark} black pixels`);
  assert.deepEqual(asked, []);
  await shown(page);
});

test('the device is handed a Markdown page as it is drawn, a checked box checked', async (t) => {
  const page = await show(t, 'report.md', '# Report\n\nA paragraph with *emphasis* and `code`.\n\n- [x] done\n- [ ] not done\n\n| name | value |\n|:-----|------:|\n| a | 1 |\n\n```py\nreturn 1\n```\n');
  const report = file(page, 'report.md');
  await seen(report.getByRole('heading', { name: 'Report' }));
  await page.getByRole('button', { name: 'Write by hand' }).click();
  const tablet = await device(await address(page));
  const saw = await drawnNow(page, report, report);
  await accept(page);
  await sameAsDrawn(page, await tablet.handed(), saw);
  await shown(page);
});

for (const [name, content, type, anchor, the, choose] of [
  ['notes.txt', 'one\ntwo\nthree\nfour\nfive\n', 'text/plain', { lines: [2, 2] }, (page) => file(page, 'notes.txt'), (page) => line(file(page, 'notes.txt'), 4).click()],
  ['figure.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#def"/></svg>', 'image/svg+xml', { point: [0.25, 0.5] }, (page) => file(page, 'figure.svg').getByRole('img', { name: 'figure.svg' }), async (page) => {
    const box = await file(page, 'figure.svg').getByRole('img', { name: 'figure.svg' }).boundingBox();
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  }],
  ['paper.pdf', pdf('Hello annone'), 'application/pdf', { page: 1, point: [0.25, 0.5] }, (page) => file(page, 'paper.pdf').locator('canvas'), async (page) => {
    const box = await file(page, 'paper.pdf').locator('canvas').boundingBox();
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  }],
]) {
  test(`the device is handed ${name} without what the page shows over it: the mark of a comment, and the place chosen for the next`, async (t) => {
    // The file with nothing over it, to hold the picture against.
    const bare = await show(t, name, content, { type });
    await seen(the(bare));
    await bare.getByRole('button', { name: 'Write by hand' }).click();
    await seen(byHand(bare));
    const drawn = await drawnNow(bare, the(bare), file(bare, name));
    await shown(bare);

    const page = await show(t, name, content, { type, comments: [comment('c1', anchor, 'on a place')] });
    await seen(the(page));
    await page.getByRole('button', { name: 'Write by hand' }).click();
    const tablet = await device(await address(page));
    await seen(byHand(page).getByText('A device has read the code.'));
    await choose(page);
    const marked = await drawnNow(page, the(page), file(page, name));
    assert.notDeepEqual(marked.seen, drawn.seen, 'the page shows the mark and the place chosen');
    await accept(page);
    await sameAsDrawn(page, await tablet.handed(), drawn);
    await shown(page);
  });
}

// How large a picture is, and the colour at a spot of it.
const pictured = async (page, picture, x, y) => page.evaluate(async ([bytes, type, px, py]) => {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const c = canvas.getContext('2d');
  c.drawImage(bitmap, 0, 0);
  return { width: bitmap.width, height: bitmap.height, colour: Array.from(c.getImageData(px, py, 1, 1).data.slice(0, 3)) };
}, [Array.from(new Uint8Array(await picture.arrayBuffer())), picture.type, x, y]);

test('the device is handed an image whole, though the window cuts it off', async (t) => {
  // Higher than the window, with its foot in red.
  const page = await show(t, 'tall.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1600"><rect width="600" height="1600" fill="#def"/><rect y="1500" width="600" height="100" fill="#f00"/></svg>', { type: 'image/svg+xml' });
  await seen(file(page, 'tall.svg').getByRole('img', { name: 'tall.svg' }));
  await page.getByRole('button', { name: 'Write by hand' }).click();
  const tablet = await device(await address(page));
  const saw = await drawnNow(page, file(page, 'tall.svg').getByRole('img', { name: 'tall.svg' }), file(page, 'tall.svg'));
  await accept(page);
  const picture = await tablet.handed();
  await sameAsDrawn(page, picture, saw);
  const handed = await pictured(page, picture, 300, 1550);
  assert.deepEqual([handed.width, handed.height], [600, 1600]);
  assert.deepEqual(handed.colour, [255, 0, 0], 'its foot, which the window does not show');
  await shown(page);
});

test('the device is handed the page of a PDF that the human is at, whole', async (t) => {
  const page = await show(t, 'paper.pdf', pdf('Hello annone'), { type: 'application/pdf' });
  const drawing = file(page, 'paper.pdf').locator('canvas');
  await seen(drawing);
  const { width, height } = await drawing.boundingBox();
  const window = await file(page, 'paper.pdf').boundingBox();
  assert.notDeepEqual([Math.round(width), Math.round(height)], [Math.round(window.width), Math.round(window.height)], 'the page is not as large as the window');
  await page.getByRole('button', { name: 'Write by hand' }).click();
  const tablet = await device(await address(page));
  const saw = await drawnNow(page, drawing, file(page, 'paper.pdf'));
  await accept(page);
  const picture = await tablet.handed();
  await sameAsDrawn(page, picture, saw);
  const handed = await pictured(page, picture, 0, 0);
  assert.ok(Math.abs(handed.width - width) <= 1 && Math.abs(handed.height - height) <= 1, `${handed.width} × ${handed.height}, and the page ${width} × ${height}`);
  await shown(page);
});

// Where the model is drawn in each quarter of the place it is shown in,
// and how much of it in the left and the right third of its upper part:
// told by its edges, which are dark, as neither its faces, the axes beside
// it nor the ground are.
const drawnIn = (page) => page.evaluate(() => {
  const shown = document.querySelector('#place canvas');
  const copy = new OffscreenCanvas(shown.width, shown.height);
  const c = copy.getContext('2d', { willReadFrequently: true });
  c.drawImage(shown, 0, 0);
  const [w, h] = [shown.width / 2, shown.height / 2];
  const quarter = (column, row) => {
    const { data } = c.getImageData(column * w, row * h, w, h);
    const filled = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = data.subarray((y * Math.floor(w) + x) * 4);
        if (r < 150 && Math.max(r, g, b) - Math.min(r, g, b) < 40) filled.push([x, y]);
      }
    }
    if (filled.length === 0) return { filled: 0 };
    const xs = filled.map(([x]) => x);
    const ys = filled.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const upper = filled.filter(([, y]) => y < top + (bottom - top) * 0.4);
    return { filled: filled.length, width: right - left, height: bottom - top, upperLeft: upper.filter(([x]) => x < left + (right - left) / 3).length, upperRight: upper.filter(([x]) => x > right - (right - left) / 3).length };
  };
  return { top: quarter(0, 0), none: quarter(1, 0), front: quarter(0, 1), right: quarter(1, 1) };
});

test('the human sees a model for a 3D printer from any side and in three views, each side as a drawing shows it', async (t) => {
  const page = await show(t, 'bracket.stl', bracket());
  const model = file(page, 'bracket.stl');
  // From any side: the model is drawn, with its axes named.
  await seen(model.locator('canvas'));
  for (const axis of ['X', 'Y', 'Z']) await seen(model.getByText(axis, { exact: true }));
  const any = await drawnIn(page);
  assert.ok(any.top.filled + any.front.filled + any.right.filled + any.none.filled > 500, 'the model is drawn');
  // Turned by dragging, it is seen from another side.
  const before = await page.locator('#place canvas').screenshot();
  const at = await model.locator('canvas').boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 150, at.y + at.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  assert.notDeepEqual(await page.locator('#place canvas').screenshot(), before, 'the model turned');

  // In three views, each says which side it is and how the axes run in it.
  await page.getByRole('button', { name: 'Three views' }).click();
  for (const side of ['Top: X →, Y ↑', 'Front: X →, Z ↑', 'Right: Y →, Z ↑']) await seen(model.getByText(side, { exact: true }));
  const three = await drawnIn(page);
  assert.equal(three.none.filled, 0, 'the quarter beside the top is empty');
  // The top is the slab's 40 by 20; the front and the right are to the same scale.
  assert.ok(Math.abs(three.top.width / three.top.height - 2) < 0.1, `the top: ${JSON.stringify(three.top)}`);
  assert.ok(Math.abs(three.front.width - three.top.width) <= 2 && Math.abs(three.right.width - three.top.height) <= 2, `one scale: ${JSON.stringify(three)}`);
  // The block stands at the left of the front, and at the left of the
  // right side, where the front of the model is.
  assert.ok(three.front.upperLeft > 0 && three.front.upperRight === 0, `the front: ${JSON.stringify(three.front)}`);
  assert.ok(three.right.upperLeft > 0 && three.right.upperRight === 0, `the right: ${JSON.stringify(three.right)}`);
  // In a place as low as a chat gives a file, the three views are all in
  // sight still, smaller.
  await page.evaluate(() => { document.getElementById('place').style.height = '300px'; });
  await page.waitForFunction(() => document.querySelector('#place canvas').clientHeight < 300);
  const [drawing, room] = await page.evaluate(() => [document.querySelector('#place canvas').getBoundingClientRect().bottom, document.querySelector('#place article').getBoundingClientRect().bottom]);
  assert.ok(drawing <= room, `the drawing ends at ${drawing}, and the room for the file at ${room}`);
  const low = await drawnIn(page);
  assert.ok(low.top.filled > 0 && low.front.upperLeft > 0 && low.right.upperLeft > 0, `the three views in a low place: ${JSON.stringify(low)}`);
  await shown(page);
});

test('the device is handed the views of a model as they are drawn, each named with its axes', async (t) => {
  const page = await show(t, 'bracket.stl', bracket());
  const model = file(page, 'bracket.stl');
  await page.getByRole('button', { name: 'Three views' }).click();
  await seen(model.getByText('Front: X →, Z ↑', { exact: true }));
  // The place is low, as a chat's is, and the model has given way to it:
  // the picture is of the model as it is drawn there, not as it would be
  // with room to spare.
  await page.evaluate(() => { document.getElementById('place').style.height = '300px'; });
  await page.waitForFunction(() => document.querySelector('#place canvas').clientHeight < 300);
  const shownAs = await page.locator('#place .model-view').boundingBox();
  await page.getByRole('button', { name: 'Write by hand' }).click();
  const tablet = await device(await address(page));
  const saw = await drawnNow(page, page.locator('#place .model-view'), model);
  await accept(page);
  // The picture is all of what is shown, the model in it as on the page:
  // here its front, in the lower left quarter, with the block at its left.
  const picture = await tablet.handed();
  const drawn = await page.evaluate(async ([bytes, type]) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const c = canvas.getContext('2d');
    c.drawImage(bitmap, 0, 0);
    const [w, h] = [Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2)];
    const { data } = c.getImageData(0, h, w, h);
    const dark = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = data.subarray((y * w + x) * 4);
        if (r < 150 && Math.max(r, g, b) - Math.min(r, g, b) < 40) dark.push([x, y]);
      }
    }
    // The name of the view is written at its upper left corner, above the model.
    const named = dark.filter(([x, y]) => x < 160 && y < 24).length;
    const model = dark.filter(([, y]) => y >= 24);
    const xs = model.map(([x]) => x);
    const ys = model.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const upper = model.filter(([, y]) => y < top + (bottom - top) * 0.4);
    return { width: bitmap.width, height: bitmap.height, named, left: upper.filter(([x]) => x < left + (right - left) / 3).length, right: upper.filter(([x]) => x > right - (right - left) / 3).length };
  }, [Array.from(new Uint8Array(await picture.arrayBuffer())), picture.type]);
  assert.ok(Math.abs(drawn.width - shownAs.width) <= 1 && Math.abs(drawn.height - shownAs.height) <= 1, `${drawn.width} × ${drawn.height}, and what is shown ${shownAs.width} × ${shownAs.height}`);
  await sameAsDrawn(page, picture, saw);
  assert.ok(drawn.left > 0 && drawn.right === 0, `the front in the picture: ${JSON.stringify(drawn)}`);
  assert.ok(drawn.named > 50, `the front is named in the picture: ${JSON.stringify(drawn)}`);
  await shown(page);
});

test('the device is handed a picture no larger than passes, of a file that makes a large one', async (t) => {
  // Noise on a screen of fine pixels: a picture of it as it is would be
  // several times what passes.
  const page = await open(2);
  await page.goto(origin + '/');
  const noise = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 1400 });
    const c = canvas.getContext('2d');
    const pixels = c.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < pixels.data.length; i++) pixels.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
    c.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.context().close();
  const dense = await show(t, 'noise.png', Buffer.from(noise, 'base64'), { type: 'image/png', dense: true });
  await seen(file(dense, 'noise.png').getByRole('img'));
  await dense.getByRole('button', { name: 'Write by hand' }).click();
  const tablet = await device(await address(dense));
  await accept(dense);
  const handed = await tablet.handed();
  assert.equal(handed.type, 'image/jpeg', 'with less detail than as it is');
  assert.ok(handed.size <= 2 * 1024 * 1024, `${handed.size} bytes`);
  assert.ok(handed.size > 1024 * 1024, `no smaller than it need be: ${handed.size} bytes`);
  await dense.context().close();
});

test('the application receives what the human wrote on the file by hand, each time they write, and what they take back', async (t) => {
  const page = await show(t, 'notes.txt', 'one\ntwo\nthree\n');
  // What comes back is a picture: here one of each colour, to tell them apart.
  const picture = (colour) => page.evaluate(async (fill) => {
    const canvas = new OffscreenCanvas(40, 20);
    const c = canvas.getContext('2d');
    c.fillStyle = fill;
    c.fillRect(0, 0, 40, 20);
    return Array.from(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer()));
  }, colour);
  await page.getByRole('button', { name: 'Write by hand' }).click();
  const first = await device(await address(page));
  await accept(page);
  await first.handed();
  // The application learns that the device has the file and has not sent
  // it back, and then that it has.
  assert.deepEqual(await told(page, 'unsavedHandwritingChanged'), [{ signal: 'unsavedHandwritingChanged', present: true }]);
  const red = await picture('red');
  await first.write(new Blob([new Uint8Array(red)], { type: 'image/jpeg' }));
  const [one] = await told(page, 'handwritingAdded');
  assert.equal(one.type, 'image/jpeg');
  assert.deepEqual((await told(page, 'unsavedHandwritingChanged', 2)).at(-1), { signal: 'unsavedHandwritingChanged', present: false });
  assert.deepEqual(one.bytes, red);
  // The human sees what they wrote: the picture itself, here its red.
  const listed = byHand(page).getByRole('img', { name: 'Written by hand, 1' });
  await seen(listed);
  await page.waitForFunction((canvas) => canvas.width === 40, await listed.elementHandle());
  const [r, g, b] = await listed.evaluate((canvas) => Array.from(canvas.getContext('2d').getImageData(20, 10, 1, 1).data));
  assert.ok(r > 200 && g < 60 && b < 60, `the picture is drawn: ${[r, g, b]}`);
  // What the device sent back ends that pairing at the review tool.
  for (let i = 0; i < 50 && pairings.has(first.id); i++) await new Promise((done) => setTimeout(done, 100));
  assert.equal(pairings.has(first.id), false, 'the pairing is ended');
  // The human goes on reading, and writes on what they see then, by the
  // code that is there once the first writing has come.
  const second = await device(await address(page));
  assert.equal(second.joined, 204);
  await accept(page);
  assert.equal((await second.handed()).type, 'image/png');
  const blue = await picture('blue');
  await second.write(new Blob([new Uint8Array(blue)], { type: 'image/jpeg' }));
  const [, two] = await told(page, 'handwritingAdded', 2);
  assert.deepEqual(two.bytes, blue);
  await seen(page.getByRole('button', { name: 'Write by hand (2)' }));
  // They take the first back.
  await byHand(page).getByRole('listitem').filter({ has: page.getByRole('img', { name: 'Written by hand, 1' }) }).getByRole('button', { name: 'Remove' }).click();
  assert.deepEqual(await told(page, 'handwritingRemoved'), [{ signal: 'handwritingRemoved', id: 'w1' }]);
  await seen(page.getByRole('button', { name: 'Write by hand (1)' }));
  // What was written on the file as it is now is not marked; what the
  // application holds from the file as it was before is.
  await unseen(byHand(page).getByText('file changed since'));
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 20);
    canvas.getContext('2d');
    window.viewer.setHandwritings([{ id: 'old', time: '2026-12-01T10:00:00Z', fileHash: 'of the file before', picture: await canvas.convertToBlob({ type: 'image/jpeg' }) }]);
  });
  await seen(byHand(page).getByRole('listitem').getByText('file changed since'));
  await shown(page);
});

test('the human writes by hand only where the application permits it', async (t) => {
  const page = await show(t, 'notes.txt', 'one\n', { permission: { commenting: true, resolving: true, copying: true, handwriting: false } });
  await seen(file(page, 'notes.txt').getByText('one', { exact: true }));
  await unseen(page.getByRole('button', { name: 'Write by hand' }));
  await page.evaluate(() => window.viewer.setPermission({ commenting: true, resolving: true, copying: true, handwriting: true }));
  await seen(page.getByRole('button', { name: 'Write by hand' }));
  await shown(page);
});

test('the browser complained of nothing but the script and the image it kept a notebook from running and loading', () => {
  const kept = [
    "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.",
    `Loading the image '${origin}/elsewhere/image.png' violates the following Content Security Policy directive: "img-src data:". The action has been blocked.`,
  ];
  // Picturing what has a style of its own, an image, the page of a PDF or
  // a model with the names of its views, the library that draws the
  // picture sets that style on its own copy, which the page's policy
  // reports and which the picture does not need.
  const styled = (c) => c.startsWith("Applying inline style violates the following Content Security Policy directive 'style-src 'self''.");
  // A model is drawn by the graphics card, and what is drawn there is read
  // back to picture it, here and for the device: the browser says that
  // this is slow.
  const readBack = (c) => c.includes('GPU stall due to ReadPixels');
  assert.deepEqual(complaints.filter((c) => !kept.includes(c) && !styled(c) && !readBack(c)), []);
});
