// What the page a chat is handed does in a chat's frame: the window it
// makes of the frame, and how a review is finished and kept.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { servedAs } from '../server/served.js';
import { classify, HEAD } from '../viewer/index.js';
import { pdf } from './files.mjs';

const root = new URL('..', import.meta.url);
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript' };
let server, browser, origin;
// The files the server keeps, as annone's does: served in parts.
const files = new Map();

before(async () => {
  const chat = (await build({ entryPoints: [new URL('test/chat.js', root).pathname], bundle: true, format: 'esm', write: false })).outputFiles[0].text;
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/') {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><meta charset="utf-8"><body style="margin:0"><script type="module" src="/chat.js"></script>');
    } else if (path === '/chat.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(chat);
    } else if (path === '/app.html') {
      res.setHeader('content-type', 'text/html');
      res.end(readFileSync(new URL('dist/app.html', root)));
    } else if (files.has(path)) {
      const { content, type } = files.get(path);
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      const from = range ? Number(range[1]) : 0;
      const to = range && range[2] !== '' ? Math.min(Number(range[2]), content.length - 1) : content.length - 1;
      res.statusCode = range ? 206 : 200;
      res.setHeader('content-type', type);
      res.setHeader('accept-ranges', 'bytes');
      if (range) res.setHeader('content-range', `bytes ${from}-${to}/${content.length}`);
      res.end(content.subarray(from, to + 1));
    } else if (path.startsWith('/pdfjs/') && !path.includes('..')) {
      res.setHeader('content-type', types[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream');
      res.end(readFileSync(new URL('dist/assets' + path, root)));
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

const WIDTH = 768; // about what a conversation gives a view

// Shows a file in a chat's frame; gives the chat's page and the view's frame.
async function show(name, content, type, viewState) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof window.chat === 'function');
  const bytes = Buffer.from(content);
  const kind = classify(name, bytes.length, bytes.subarray(0, HEAD));
  const kept = `/files/${files.size}`;
  files.set(kept, { content: bytes, type: servedAs(name, kind) });
  const file = { name, kind, url: origin + kept, pdfjs: origin + '/pdfjs/' };
  await page.evaluate((args) => window.chat(args), { width: WIDTH, file, viewState });
  const view = page.frames()[1];
  await view.waitForSelector('#comments');
  return { page, view };
}

const long = Array.from({ length: 200 }, (_, i) => 'line ' + (i + 1)).join('\n');
const told = (page) => page.evaluate(() => window.said);

test('the view is as high as a short file and what is said of it need', async () => {
  const { page, view } = await show('notes.txt', 'one\ntwo\nthree\n', 'text/plain');
  const heights = () => view.evaluate(() => [innerHeight, Math.ceil(document.body.getBoundingClientRect().height)]);
  await view.waitForFunction(() => innerHeight === Math.ceil(document.body.getBoundingClientRect().height));
  const [before] = await heights();
  assert.ok(before < 600, `a file of three lines is shown in ${before} pixels`);
  await view.locator('td.n[data-line="2"]').click();
  await view.waitForFunction((h) => innerHeight > h && innerHeight === Math.ceil(document.body.getBoundingClientRect().height), before);
  await page.close();
});

test('given room of its own the view fills it, and is as high as its content again when back in the conversation', async () => {
  const { page, view } = await show('notes.txt', 'one\ntwo\nthree\n', 'text/plain');
  await view.waitForFunction(() => innerHeight === Math.ceil(document.body.getBoundingClientRect().height));
  const inline = await view.evaluate(() => innerHeight);
  await view.locator('#wide', { hasText: 'Expand' }).click();
  await view.locator('#wide', { hasText: 'Collapse' }).waitFor();
  assert.deepEqual(await view.evaluate(() => {
    const bottom = (id) => Math.round(document.getElementById(id).getBoundingClientRect().bottom);
    return { window: innerHeight, view: Math.round(document.body.getBoundingClientRect().height), comments: bottom('comments') };
  }), { window: 900, view: 900, comments: 900 });
  await view.locator('#wide').click();
  await view.locator('#wide', { hasText: 'Expand' }).waitFor();
  await view.waitForFunction((h) => innerHeight === h, inline);
  await page.close();
});

test('the view is a window of a limited height, in which a long file scrolls and the comments stay in sight', async () => {
  const { page, view } = await show('notes.txt', long, 'text/plain');
  await view.waitForFunction(() => innerHeight === 600);
  // The file's pane scrolls, down to where the comments' pane begins; the page does not.
  assert.deepEqual(await view.evaluate(() => {
    const content = document.getElementById('content');
    return {
      page: document.documentElement.scrollHeight > innerHeight,
      file: content.scrollHeight > content.clientHeight,
      apart: Math.round(content.getBoundingClientRect().bottom) <= Math.round(document.getElementById('comments').getBoundingClientRect().top),
    };
  }), { page: false, file: true, apart: true });
  await view.locator('td.n[data-line="150"]').scrollIntoViewIfNeeded();
  await view.locator('td.n[data-line="150"]').click();
  const seen = await view.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
    return { window: innerHeight, line: box(document.getElementById('L150')), field: box(document.querySelector('#composer textarea')), comments: box(document.getElementById('comments')) };
  });
  assert.equal(seen.window, 600);
  assert.ok(seen.field[0] >= 0 && seen.field[1] <= 600, `the field a comment is written in is in the window: ${seen.field}`);
  assert.ok(seen.line[0] >= 0 && seen.line[1] <= seen.comments[0], `the line pointed at is in the window, above the comments: ${seen.line} above ${seen.comments}`);
  await page.close();
});

test("a PDF's header is no wider than the window", async () => {
  const { page, view } = await show('paper.pdf', pdf('Hello annone'), 'application/pdf');
  await view.waitForSelector('.canvas.page.drawn');
  assert.equal(await view.evaluate(() => document.documentElement.scrollWidth), WIDTH);
  await page.close();
});

test('a review is finished once: the comments go to the chat with their places, and the view then takes none', async () => {
  const { page, view } = await show('notes.txt', 'one\ntwo\nthree\n', 'text/plain');
  await view.locator('td.n[data-line="2"]').click();
  await view.locator('#composer textarea').fill('why two?');
  assert.equal(await view.locator('#finish button').isDisabled(), true, 'not while a comment is being written');
  await view.locator('#composer .save').click();
  await view.waitForSelector('#list li');
  assert.equal(await view.locator('#finish button').isDisabled(), false);
  await view.locator('#finish button').click();
  await view.waitForFunction(() => !document.querySelector('#finish button'));
  const said = await told(page);
  assert.deepEqual(said.messages.map((m) => m.content[0].text), ['The review in the annone viewer is finished. The comments, each with its place:\n\nnotes.txt\n  L2  "two"\n    why two?']);
  assert.equal(said.states.at(-1).finished, true);
  assert.equal(await view.locator('#list li button').count(), 0);
  await view.locator('td.n[data-line="1"]').click();
  assert.equal(await view.locator('#composer').count(), 0);
  await page.close();
});

test('a review is finished with no comment', async () => {
  const { page, view } = await show('notes.txt', 'one\n', 'text/plain');
  await view.locator('#finish button').click();
  await view.waitForFunction(() => !document.querySelector('#finish button'));
  assert.deepEqual((await told(page)).messages.map((m) => m.content[0].text), ['The review of notes.txt in the annone viewer is finished, with no comment.']);
  await page.close();
});

test('a file annone no longer keeps is said to be gone', async () => {
  const page = await browser.newPage();
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof window.chat === 'function');
  await page.evaluate((args) => window.chat(args), { width: WIDTH, file: { name: 'notes.txt', kind: 'text', url: origin + '/files/gone', pdfjs: origin + '/pdfjs/' } });
  await page.frames()[1].waitForFunction(() => document.body.textContent.includes('no longer there'));
  await page.close();
});

test('a view opened again is as the chat kept it: its comments, and finished if it was', async () => {
  const first = await show('notes.txt', 'one\ntwo\n', 'text/plain');
  await first.view.locator('td.n[data-line="1"]').click();
  await first.view.locator('#composer textarea').fill('kept');
  await first.view.locator('#composer .save').click();
  await first.view.waitForSelector('#list li');
  const open = (await told(first.page)).states.at(-1);
  await first.view.locator('#finish button').click();
  await first.view.waitForFunction(() => !document.querySelector('#finish button'));
  const finished = (await told(first.page)).states.at(-1);
  await first.page.close();

  const again = await show('notes.txt', 'one\ntwo\n', 'text/plain', open);
  assert.equal(await again.view.locator('#list li .body').textContent(), 'kept');
  assert.equal(await again.view.locator('#finish button').count(), 1);
  await again.page.close();

  const after = await show('notes.txt', 'one\ntwo\n', 'text/plain', finished);
  assert.equal(await after.view.locator('#list li .body').textContent(), 'kept');
  assert.equal(await after.view.locator('#finish button').count(), 0);
  await after.page.close();
});
