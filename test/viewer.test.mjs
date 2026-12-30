// What the viewer does in a real browser, for each kind of file: what can
// be pointed at, what a comment then holds, and that nothing the file
// holds runs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { pdf, wav } from './files.mjs';

const root = new URL('..', import.meta.url);
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
let server, browser, origin;
const complaints = [];

before(async () => {
  const bundle = await build({ entryPoints: [new URL('test/harness.js', root).pathname], bundle: true, format: 'esm', write: false });
  const harness = bundle.outputFiles[0].text;
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    // The policy isotty's viewer is served under, with what a page that
    // holds the file itself needs added: its own images and frames.
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; font-src 'self'; media-src 'self' blob:; frame-src 'self'");
    if (path === '/') {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/viewer.css"><body><script type="module" src="/harness.js"></script>');
    } else if (path === '/harness.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(harness);
    } else if (path === '/viewer.css') {
      res.setHeader('content-type', 'text/css');
      res.end(readFileSync(new URL('viewer/viewer.css', root)));
    } else if (path.startsWith('/pdfjs/') && !path.includes('..')) {
      res.setHeader('content-type', types[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream');
      res.end(readFileSync(new URL('node_modules/pdfjs-dist/' + path.slice('/pdfjs/'.length), root)));
    } else {
      res.statusCode = path === '/favicon.ico' ? 204 : 404;
      res.end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.ANNONE_TEST_CHROME, args: ['--no-sandbox'] });
});

after(async () => {
  await browser.close();
  server.close();
});

async function show(name, content, type = 'application/octet-stream', query = '', kept = []) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') complaints.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => complaints.push(`${name}: ${e.message}`));
  page.on('dialog', (d) => { complaints.push(`${name}: a dialog opened: ${d.message()}`); d.dismiss(); });
  await page.goto(origin + '/' + query);
  await page.waitForFunction(() => typeof window.show === 'function');
  const base64 = Buffer.from(content).toString('base64');
  await page.evaluate(([n, b, t, k]) => window.show(n, b, t, k), [name, base64, type, kept]);
  return page;
}

async function comment(page, body) {
  await page.locator('#composer textarea').fill(body);
  await page.locator('#composer .save').click();
  await page.waitForFunction(() => !document.getElementById('composer') || document.querySelector('#composer textarea').value === '');
}

test('a text takes a comment on a line or a range of lines', async () => {
  const page = await show('notes.txt', 'one\ntwo <b>bold</b>\nthree\nfour\n');
  assert.equal(await page.locator('table.text tr').count(), 4);
  assert.equal(await page.locator('#L2 .c').textContent(), 'two <b>bold</b>');
  await page.locator('td.n[data-line="2"]').click();
  await page.locator('td.n[data-line="3"]').click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('#composer .where').textContent(), 'Comment on lines 2–3');
  await comment(page, 'these two');
  assert.deepEqual((await page.evaluate(() => window.comments())).map((c) => c.anchor), [{ lines: [2, 3], quote: 'two <b>bold</b>' }]);
  assert.equal(await page.locator('td.n.has').count(), 2);
  assert.equal(await page.evaluate(() => window.said()), 'notes.txt\n  L2-3  "two <b>bold</b>"\n    these two');
  await page.close();
});

test('a comment is edited, resolved and deleted in its place, with no dialog', async () => {
  const page = await show('notes.txt', 'one\ntwo\n', undefined, '?resolve');
  await page.locator('td.n[data-line="1"]').click();
  await comment(page, 'first');
  await page.locator('#list li button', { hasText: 'Edit' }).click();
  await page.locator('#list li textarea').fill('first, edited');
  await page.locator('#list li button', { hasText: 'Save' }).click();
  await page.waitForFunction(() => document.querySelector('#list .body')?.textContent === 'first, edited');
  await page.locator('#list li input[type=checkbox]').check();
  await page.waitForFunction(() => document.querySelector('#list li.resolved'));
  await page.locator('#list li button', { hasText: 'Delete' }).click();
  await page.locator('#list li button', { hasText: 'Keep it' }).click();
  assert.equal(await page.locator('#list li').count(), 1);
  await page.locator('#list li button', { hasText: 'Delete' }).click();
  await page.locator('#list li button', { hasText: 'Delete it' }).click();
  await page.waitForFunction(() => document.querySelectorAll('#list li').length === 0);
  await page.close();
});

test('a comment is being written while its text is not saved, and edited while its field is open', async () => {
  const page = await show('notes.txt', 'one\ntwo\n');
  const writing = () => page.evaluate(() => window.writing());
  assert.equal(await writing(), false);
  await page.locator('td.n[data-line="1"]').click();
  assert.equal(await writing(), false, 'a place pointed at, with nothing written yet');
  await page.locator('#composer textarea').fill('half a thought');
  assert.equal(await writing(), true);
  await page.locator('#composer .save').click();
  await page.waitForFunction(() => document.querySelectorAll('#list li').length === 1);
  assert.equal(await writing(), false);
  await page.locator('#list li button', { hasText: 'Edit' }).click();
  assert.equal(await writing(), true);
  await page.locator('#list li button', { hasText: 'Cancel' }).click();
  assert.equal(await writing(), false);
  await page.close();
});

test('a comment the application says the file has changed since is shown as one, for the human to tell before resolving it', async () => {
  const at = '2026-12-30T00:00:00Z';
  const page = await show('notes.txt', 'one\ntwo\n', undefined, '?resolve', [
    { id: 'a', at, anchor: { lines: [1, 1], quote: 'one' }, body: 'made before the file changed', stale: true },
    { id: 'b', at, anchor: { lines: [2, 2], quote: 'two' }, body: 'made on the file as it is' },
  ]);
  assert.deepEqual(await page.locator('#list li').evaluateAll((items) => items.map((li) => [li.querySelector('.body').textContent, li.classList.contains('stale')])), [
    ['made before the file changed', true],
    ['made on the file as it is', false],
  ]);
  assert.match(await page.locator('#list li.stale .where').evaluate((el) => getComputedStyle(el, '::after').content), /file changed since/);
  await page.close();
});

test('a comment is not marked resolved where the host does not ask for that', async () => {
  const page = await show('notes.txt', 'one\ntwo\n');
  await page.locator('td.n[data-line="1"]').click();
  await comment(page, 'first');
  assert.equal(await page.locator('#list li input[type=checkbox]').count(), 0);
  assert.equal(await page.locator('#list li button').count(), 2);
  await page.close();
});

test('a frozen viewer shows what was said and takes or changes no comment', async () => {
  const page = await show('notes.txt', 'one\ntwo\n');
  await page.locator('td.n[data-line="1"]').click();
  await comment(page, 'first');
  await page.locator('td.n[data-line="2"]').click();
  assert.equal(await page.locator('#composer').count(), 1);
  await page.evaluate(() => window.freeze());
  assert.equal(await page.locator('#composer').count(), 0);
  assert.equal(await page.locator('#list li .body').textContent(), 'first');
  assert.equal(await page.locator('#list li button, #list li input').count(), 0);
  assert.equal(await page.locator('td.n.has').count(), 1);
  await page.locator('td.n[data-line="2"]').click();
  assert.equal(await page.locator('#composer').count(), 0);
  assert.equal(await page.locator('tr.sel').count(), 0);
  assert.equal((await page.evaluate(() => window.comments())).length, 1);
  await page.close();
});

test('a Markdown page takes a comment on a block, which names its source lines, and runs nothing the file holds', async () => {
  const source = '# Title\n\nA paragraph\nover two lines.\n\n- one\n- two\n\n<script>document.title = "ran"</script>\n\n<img src=x onerror="document.title=\'ran\'">\n\n[js](javascript:document.title="ran")\n';
  const page = await show('report.md', source);
  await page.locator('#page p', { hasText: 'A paragraph' }).click();
  assert.equal(await page.locator('#composer .where').textContent(), 'Comment on lines 3–4');
  await comment(page, 'on the paragraph');
  await page.locator('#page li', { hasText: 'two' }).click();
  await comment(page, 'on the item');
  assert.deepEqual((await page.evaluate(() => window.comments())).map((c) => c.anchor), [
    { lines: [3, 4], quote: 'A paragraph over two lines.' },
    { lines: [7, 7], quote: 'two' },
  ]);
  // The source carries the same lines, and the same marks.
  await page.locator('#as-source').click();
  assert.equal(await page.locator('#source td.n.has').count(), 3);
  assert.equal(await page.title(), 'report.md');
  assert.equal(await page.locator('#page script, #page img[onerror]').count(), 0);
  assert.equal(await page.locator('#page a[href^="javascript"]').count(), 0);
  await page.close();
});

test('an image takes a comment on a spot or an area, in fractions of it', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#def"/><script>document.title = "ran"</script></svg>';
  const page = await show('figure.svg', svg, 'image/svg+xml');
  const image = page.locator('#image');
  await image.waitFor();
  const box = await image.boundingBox();
  await page.mouse.click(box.x + box.width / 4, box.y + box.height / 2);
  assert.equal(await page.locator('#composer .where').textContent(), 'Comment on at (25%, 50%)');
  await comment(page, 'here');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.6);
  await page.mouse.up();
  await comment(page, 'this part');
  // The mouse is on a whole pixel, so the fractions are near, not exact.
  const [spot, area] = (await page.evaluate(() => window.comments())).map((c) => c.anchor);
  const near = (values, wanted) => values.every((v, i) => Math.abs(v - wanted[i]) < 0.01);
  assert.ok(near(spot.point, [0.25, 0.5]) && Object.keys(spot).length === 1, JSON.stringify(spot));
  assert.ok(near(area.rect, [0.5, 0.2, 0.4, 0.4]) && Object.keys(area).length === 1, JSON.stringify(area));
  assert.equal(await page.locator('.canvas .mark').count(), 2);
  assert.equal(await page.evaluate(() => window.said()), 'figure.svg\n  (25%, 50%)\n    here\n  area (50%, 20%) 40%x40%\n    this part');
  assert.equal(await page.title(), 'figure.svg');
  await page.close();
});

test('a notebook takes a comment on a cell, a line of its code or one of its outputs', async () => {
  const nb = {
    nbformat: 4,
    cells: [
      { id: 'a1', cell_type: 'markdown', source: ['# Heading\n', '\n', 'Some text.'] },
      {
        id: 'b2', cell_type: 'code', execution_count: 3, source: 'x = 1\nprint(x)',
        outputs: [
          { output_type: 'stream', name: 'stdout', text: '\u001b[31m1\u001b[0m\n' },
          { output_type: 'execute_result', data: { 'text/html': '<table><tr><td>cell</td></tr></table><script>parent.document.title = "ran"</script>', 'text/plain': 'cell' } },
        ],
      },
    ],
  };
  const page = await show('work.ipynb', JSON.stringify(nb));
  assert.equal(await page.locator('section.cell').count(), 2);
  assert.equal(await page.locator('.output pre.stream').textContent(), '1');
  await page.locator('section.cell[data-cell="2"] td.n[data-line="2"]').click();
  await comment(page, 'this line');
  await page.locator('section.cell[data-cell="2"] .output[data-output="2"] > .label').click();
  await comment(page, 'this table');
  await page.locator('section.cell[data-cell="1"] > .label').click();
  await comment(page, 'this cell');
  assert.deepEqual((await page.evaluate(() => window.comments())).map((c) => c.anchor), [
    { cell: 2, cell_id: 'b2', lines: [2, 2], quote: 'print(x)' },
    { cell: 2, cell_id: 'b2', output: 2 },
    { cell: 1, cell_id: 'a1' },
  ]);
  assert.equal(await page.evaluate(() => window.said()), 'work.ipynb\n  cell 2 (id b2) L2  "print(x)"\n    this line\n  cell 2 (id b2) output 2\n    this table\n  cell 1 (id a1)\n    this cell');
  // The table is in a frame that ran nothing.
  const frame = page.frameLocator('iframe.html');
  assert.equal(await frame.locator('td').textContent(), 'cell');
  assert.equal(await page.title(), 'work.ipynb');
  await page.close();
});

test('a PDF is drawn and takes a comment on an area of a page, which quotes the text in it', async () => {
  const page = await show('paper.pdf', pdf('Hello annone'), 'application/pdf');
  await page.locator('.canvas.page.drawn').waitFor();
  const box = await page.locator('.canvas.page canvas').boundingBox();
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.6);
  await page.mouse.up();
  await comment(page, 'this sentence');
  const [made] = await page.evaluate(() => window.comments());
  assert.equal(made.anchor.page, 1);
  assert.equal(made.anchor.quote, 'Hello annone');
  assert.equal(await page.evaluate(() => window.said()), 'paper.pdf\n  page 1 area (5%, 20%) 90%x40%  "Hello annone"\n    this sentence');
  await page.close();
});

test('a sound takes a comment at the moment it is paused at, and a click on the comment goes back to that moment', async () => {
  const page = await show('talk.wav', wav(), 'audio/wav');
  const seek = (to) => page.evaluate((t) => new Promise((done) => {
    const media = document.getElementById('media');
    media.addEventListener('seeked', done, { once: true });
    media.currentTime = t;
  }), to);
  await page.waitForFunction(() => document.getElementById('media').readyState >= 1);
  await seek(0.5);
  assert.equal(await page.locator('#composer .where').textContent(), 'Comment on at 0:00.5');
  await comment(page, 'a click here');
  assert.deepEqual((await page.evaluate(() => window.comments())).map((c) => c.anchor), [{ time: 0.5 }]);
  assert.equal(await page.evaluate(() => window.said()), 'talk.wav\n  at 0:00.5\n    a click here');
  await seek(0.1);
  await page.locator('#list li .where').click();
  await page.waitForFunction(() => document.getElementById('media').currentTime === 0.5);
  await page.close();
});

test('a click on a comment goes back to its place', async () => {
  const text = Array.from({ length: 300 }, (_, i) => 'line ' + (i + 1)).join('\n');
  const page = await show('long.txt', text, undefined, '', [{ id: 'a', at: '2026-12-30T00:00:00Z', anchor: { lines: [250, 250], quote: 'line 250' }, body: 'far down' }]);
  await page.locator('#list li .where').click();
  await page.waitForFunction(() => {
    const row = document.getElementById('L250');
    const box = row.getBoundingClientRect();
    return row.classList.contains('focus') && box.top >= 0 && box.bottom <= innerHeight;
  });
  await page.close();
});

test('a comment being edited is kept when another place is pointed at, in a text and in an image alike', async () => {
  for (const [name, content, type, anchor, point] of [
    ['notes.txt', 'one\ntwo\n', undefined, { lines: [1, 1], quote: 'one' }, (page) => page.locator('td.n[data-line="2"]').click()],
    ['figure.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#def"/></svg>', 'image/svg+xml', { point: [0.1, 0.1] }, (page) => page.locator('#image').click({ position: { x: 200, y: 100 } })],
  ]) {
    const page = await show(name, content, type, '', [{ id: 'a', at: '2026-12-30T00:00:00Z', anchor, body: 'first' }]);
    await page.locator('#image, table.text').waitFor();
    await page.locator('#list li button', { hasText: 'Edit' }).click();
    await page.locator('#list li textarea').fill('first, being edited');
    await point(page);
    await page.locator('#composer').waitFor();
    assert.equal(await page.locator('#list li textarea').inputValue(), 'first, being edited', name);
    await page.close();
  }
});

test('a comment on a place this kind of file has none of is listed, and nothing more', async () => {
  const page = await show('notes.txt', 'one\ntwo\n', undefined, '', [{ id: 'a', at: '2026-12-30T00:00:00Z', anchor: { time: 3 }, body: 'from when this was a sound' }]);
  assert.equal(await page.locator('#list li .body').textContent(), 'from when this was a sound');
  await page.locator('#list li .where').click();
  assert.equal(await page.locator('.has, .mark, .focus').count(), 0);
  await page.close();
});

test('what is neither text nor shown takes a comment as a whole', async () => {
  const page = await show('data.bin', Buffer.from([0, 1, 2, 3, 0, 255]));
  assert.equal(await page.locator('#composer .where').textContent(), 'Comment on the whole file');
  await comment(page, 'the whole of it');
  assert.equal(await page.evaluate(() => window.said()), 'data.bin\n  whole file\n    the whole of it');
  await page.close();
});

test('the browser complained of nothing but the script it kept from running', () => {
  const kept = "work.ipynb: Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.";
  assert.deepEqual(complaints, [kept]);
});
