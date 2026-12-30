// The Server's page by itself, in a frame that plays the chat's part, given
// a result made up here in place of the Worker's: how high the page is, how
// it fills room of its own, and how it is opened again from what the chat
// kept. This is not end to end, the Worker is not in it: server.test.mjs is.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { servedAs } from '../server/served.js';
import { Viewer } from '../viewer/index.js';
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

async function chat() {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof window.chat === 'function');
  return page;
}

// What the tool would have said of a file the Server keeps.
const result = (file) => ({ content: [{ type: 'text', text: 'shown' }], _meta: { annone: file } });

const WIDTH = 768; // about what a conversation gives a view

// The agent shows a file: the chat's page, the frame the view is in, and
// what the chat was told by it.
async function show(name, content, { viewState } = {}) {
  const page = await chat();
  const bytes = Buffer.from(content);
  const kind = Viewer.kindOf(name);
  const kept = `/files/${files.size}`;
  files.set(kept, { content: bytes, type: servedAs(name, kind) });
  const file = { name, kind, hash: 'kept-' + files.size, url: origin + kept, pdfjs: origin + '/pdfjs/' };
  await page.evaluate((args) => window.chat(args), { width: WIDTH, page: '/app.html', result: result(file), viewState });
  const frame = page.frames()[1];
  const view = page.frameLocator('iframe');
  await view.getByRole('complementary', { name: 'Comments' }).waitFor();
  return { page, frame, view };
}

const long = Array.from({ length: 200 }, (_, i) => 'line ' + (i + 1)).join('\n');
const told = (page) => page.evaluate(() => window.said);
const line = (view, n) => view.getByRole('button', { name: `Line ${n}`, exact: true });
const finish = (view) => view.getByRole('button', { name: 'Finish review' });
const composer = (view) => view.getByRole('form', { name: 'New comment' });
const listed = (view) => view.getByRole('complementary', { name: 'Comments' }).getByRole('listitem');
const fits = (frame) => frame.waitForFunction(() => innerHeight === Math.ceil(document.body.getBoundingClientRect().height));

// Where a part of the view is in the view's own window.
async function boxOf(page, locator) {
  const frame = await page.locator('iframe').boundingBox();
  const box = await locator.boundingBox();
  return { ...box, x: box.x - frame.x, y: box.y - frame.y };
}

async function write(view, body) {
  await composer(view).getByLabel('Your comment').fill(body);
  await composer(view).getByRole('button', { name: 'Save' }).click();
}

// Show the human a file to review

test('the human sees the file in the conversation, in a view as high as a short file and what is said of it need', async () => {
  const { page, frame, view } = await show('notes.txt', 'one\ntwo\nthree\n');
  await view.getByText('notes.txt', { exact: true }).waitFor();
  await view.getByText('three', { exact: true }).waitFor();
  await finish(view).waitFor();
  await fits(frame);
  const before = await frame.evaluate(() => innerHeight);
  assert.ok(before < 600, `a file of three lines is shown in ${before} pixels`);
  await line(view, 2).click();
  await frame.waitForFunction((h) => innerHeight > h && innerHeight === Math.ceil(document.body.getBoundingClientRect().height), before);
  await page.close();
});

test('given room of its own the view fills it, and is as high as its content again when back in the conversation', async () => {
  const { page, frame, view } = await show('notes.txt', 'one\ntwo\nthree\n');
  await fits(frame);
  const inline = await frame.evaluate(() => innerHeight);
  const expand = await boxOf(page, view.getByRole('button', { name: 'Expand' }));
  const file = await boxOf(page, view.getByRole('article', { name: 'notes.txt' }));
  assert.ok(expand.y + expand.height <= file.y, `the button is among the tools above the file: ${JSON.stringify({ expand, file })}`);
  await view.getByRole('button', { name: 'Expand' }).click();
  await view.getByRole('button', { name: 'Collapse' }).waitFor();
  await frame.waitForFunction(() => innerHeight === 900);
  const comments = await boxOf(page, view.getByRole('complementary', { name: 'Comments' }));
  const bar = await boxOf(page, finish(view));
  assert.ok(comments.y + comments.height > 800 && bar.y > comments.y + comments.height - 1 && bar.y + bar.height <= 900, `the comments reach down to the bar at the foot of the room: ${JSON.stringify({ comments, bar })}`);
  await view.getByRole('button', { name: 'Collapse' }).click();
  await view.getByRole('button', { name: 'Expand' }).waitFor();
  await frame.waitForFunction((h) => innerHeight === h, inline);
  await page.close();
});

test('a long file is in a window of a limited height: the file scrolls in it, and the comments and the end of the review stay in sight', async () => {
  const { page, frame, view } = await show('notes.txt', long);
  await frame.waitForFunction(() => innerHeight === 600);
  assert.equal(await frame.evaluate(() => document.documentElement.scrollHeight > innerHeight), false, 'the page itself does not scroll');
  const file = view.getByRole('article', { name: 'notes.txt' });
  assert.equal(await file.evaluate((el) => el.scrollHeight > el.clientHeight), true, 'the file scrolls in its pane');
  await line(view, 150).scrollIntoViewIfNeeded();
  await line(view, 150).click();
  const within = async (locator, what) => {
    const box = await boxOf(page, locator);
    assert.ok(box.y >= 0 && box.y + box.height <= 600, `${what} is in the window: ${JSON.stringify(box)}`);
  };
  await within(line(view, 150), 'the line pointed at');
  await within(composer(view).getByLabel('Your comment'), 'the field a comment is written in');
  await within(finish(view), 'the button that finishes the review');
  await page.close();
});

test("a PDF's tools are no wider than the window", async () => {
  const { page, frame, view } = await show('paper.pdf', pdf('Hello annone'));
  await view.getByLabel('Find in the PDF').waitFor();
  assert.equal(await frame.evaluate(() => document.documentElement.scrollWidth), WIDTH);
  await page.close();
});

test('the human is told when annone no longer keeps the file', async () => {
  const page = await chat();
  await page.evaluate((args) => window.chat(args), { width: WIDTH, page: '/app.html', result: result({ name: 'notes.txt', kind: 'text', hash: 'gone', url: origin + '/files/gone', pdfjs: origin + '/pdfjs/' }) });
  await page.frameLocator('iframe').getByText('annone keeps a file for an hour, and this one is no longer there. Have it shown again.').waitFor();
  await page.close();
});

// Point at places in the file and comment on them; read what the human said

test('the human comments and finishes the review once: the agent reads the comments, each with its anchor, and the view then takes none', async () => {
  const { page, view } = await show('notes.txt', 'one\ntwo\nthree\n');
  await line(view, 2).click();
  await line(view, 3).click({ modifiers: ['Shift'] });
  await composer(view).getByLabel('Your comment').fill('why two?\nAnd why three?');
  assert.equal(await finish(view).isDisabled(), true, 'not while a comment is being written');
  await view.getByText('Save or cancel the comment you are writing first.').waitFor();
  await composer(view).getByRole('button', { name: 'Save' }).click();
  await listed(view).getByText('why two?').waitFor();
  assert.equal(await finish(view).isDisabled(), false);
  await finish(view).click();
  await view.getByText('Review finished. To review further, have the file shown again.').waitFor();
  const said = await told(page);
  assert.deepEqual(said.messages.map((m) => m.content[0].text), [
    'The review in the annone viewer is finished. The comments, each with its anchor:\n\n' +
    'file: notes.txt\ncomments:\n  - anchor:\n      lines: [2, 3]\n    body: |-\n      why two?\n      And why three?\n',
  ]);
  assert.equal(said.messages[0].role, 'user');
  assert.equal(said.states.at(-1).finished, true);
  assert.equal(await finish(view).count(), 0);
  assert.equal(await listed(view).getByRole('button', { name: 'Edit' }).count(), 0);
  assert.equal(await listed(view).getByRole('checkbox').count(), 0);
  await line(view, 1).click();
  assert.equal(await composer(view).count(), 0);
  await page.close();
});

test('the human finishes a review with no comment, and the agent is told so', async () => {
  const { page, view } = await show('notes.txt', 'one\n');
  await finish(view).click();
  await view.getByText('Review finished.').waitFor();
  assert.deepEqual((await told(page)).messages.map((m) => m.content[0].text), ['The review of notes.txt in the annone viewer is finished, with no comment.']);
  await page.close();
});

test('a view opened again is as the chat kept it: its comments, and finished if it was', async () => {
  const first = await show('notes.txt', 'one\ntwo\n');
  await line(first.view, 1).click();
  await write(first.view, 'kept');
  await listed(first.view).getByText('kept', { exact: true }).waitFor();
  const open = (await told(first.page)).states.at(-1);
  await finish(first.view).click();
  await first.view.getByText('Review finished.').waitFor();
  const finished = (await told(first.page)).states.at(-1);
  await first.page.close();
  assert.deepEqual(Object.keys(open).sort(), ['comments', 'finished', 'version']);
  assert.deepEqual(Object.keys(open.comments[0]).sort(), ['anchor', 'body', 'fileHash', 'id', 'resolved', 'time']);

  const again = await show('notes.txt', 'one\ntwo\n', { viewState: open });
  await listed(again.view).getByText('kept', { exact: true }).waitFor();
  assert.equal(await finish(again.view).count(), 1);
  await again.page.close();

  const after = await show('notes.txt', 'one\ntwo\n', { viewState: finished });
  await listed(after.view).getByText('kept', { exact: true }).waitFor();
  await after.view.getByText('Review finished.').waitFor();
  assert.equal(await finish(after.view).count(), 0);
  await after.page.close();
});
