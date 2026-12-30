// What can be done with annone Server, end to end: an agent in a chat shows
// the human a file, the human points at places in it and comments, and the
// agent reads what the human said. The Server is the real one, the Worker
// as wrangler.jsonc builds it and the page it hands a chat. What is outside
// it has a stand-in: the agent, the chat, and where the chat keeps a file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, renameSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createTestHarness } from 'wrangler';
import { pdf, webm } from '../../test/files.mjs';

const root = new URL('..', import.meta.url);
// Where the chat keeps the files of a conversation, and gives them to a
// tool by an address.
const STORE = 'https://files.chat.example';
const stored = new Map();
const asked = [];
const real = globalThis.fetch;
// Where the tests are filmed for a human to watch: one film of them all, in
// one page, slowed so that they can follow, with what each test says as a
// caption.
const films = process.env.ANNONE_TEST_FILMS;
let film;
let worker, url, sandbox, chatServer, chatOrigin, browser;

before(async () => {
  // The Worker fetches a file through this process's fetch: the chat's
  // store answers here.
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    const at = new URL(request.url);
    if (at.origin !== STORE) return real(input, init);
    asked.push(at.pathname);
    const file = stored.get(at.pathname);
    return Promise.resolve(file ? new Response(file.content, { headers: file.headers }) : new Response(null, { status: 404 }));
  };
  worker = createTestHarness({ workers: [{ configPath: new URL('wrangler.jsonc', root).pathname }] });
  ({ url } = await worker.listen());
  // The origin ChatGPT runs a view under, which it makes of the address of
  // the MCP server the view came from.
  sandbox = `https://mcp-endpoint-${createHash('sha256').update(url.origin + '/mcp').digest('hex').slice(0, 32)}.web-sandbox.oaiusercontent.com`;

  const chat = (await build({ entryPoints: [new URL('test/chat.js', root).pathname], bundle: true, format: 'esm', write: false })).outputFiles[0].text;
  chatServer = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/') {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><meta charset="utf-8"><body style="margin:0"><script type="module" src="/chat.js"></script>');
    } else if (path === '/chat.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(chat);
    } else {
      res.statusCode = path === '/favicon.ico' ? 204 : 404;
      res.end();
    }
  });
  await new Promise((done) => chatServer.listen(0, '127.0.0.1', done));
  chatOrigin = `http://127.0.0.1:${chatServer.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.ANNONE_TEST_CHROME, args: ['--no-sandbox'], slowMo: films ? 400 : 0 });
  if (films) mkdirSync(films, { recursive: true });
});

after(async () => {
  if (film) {
    await film.context().close();
    renameSync(await film.video().path(), films + '/server.webm');
  }
  await browser.close();
  chatServer.close();
  await worker.close();
  globalThis.fetch = real;
});

// The agent's part: it speaks to the Server as a chat does for it.
let calls = 0;
async function agent(method, params) {
  const response = await real(new URL('/mcp', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++calls, method, params }),
  });
  const answer = await response.json();
  assert.equal(answer.error, undefined, JSON.stringify(answer.error));
  return answer.result;
}

// The chat keeps a file, and the agent has the tool show it.
function keep(name, content, headers = {}) {
  const bytes = Buffer.from(content);
  const said = { etag: `"${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}"`, 'content-length': String(bytes.length), ...headers };
  // A header given as undefined is one the store does not send.
  stored.set('/' + name, { content: bytes, headers: Object.fromEntries(Object.entries(said).filter(([, value]) => value !== undefined)) });
}
async function call(name, address = `${STORE}/${name}`) {
  const [tool] = (await agent('tools/list')).tools;
  return { tool, result: await agent('tools/call', { name: tool.name, arguments: { file: { download_url: address, file_id: 'file-' + name, file_name: name } } }) };
}

const WIDTH = 768; // about what a conversation gives a view

// The chat's part: it takes the page the tool names from the Server, puts
// it in a frame under the origin it runs views under, and hands it the
// tool's result.
async function open(t, tool, result) {
  const size = { width: 1000, height: 1000 };
  // The Server is on this machine here, and a browser asks its user before
  // a page of the web reaches an address of the machine: the tests answer
  // that question beforehand.
  const context = () => browser.newContext({ viewport: size, permissions: ['local-network-access'], ...(films ? { recordVideo: { dir: films, size } } : {}) });
  if (films && !film) film = await (await context()).newPage();
  const page = film ?? await (await context()).newPage();
  const [view] = (await agent('resources/read', { uri: tool._meta.ui.resourceUri })).contents;
  await page.route(sandbox + '/**', (route) => route.fulfill({ contentType: 'text/html', body: view.text }));
  await page.goto(chatOrigin + '/');
  await page.waitForFunction(() => typeof window.chat === 'function');
  if (films) await page.evaluate((title) => document.body.append(Object.assign(document.createElement('p'), { textContent: title, style: 'margin:0;padding:.7em 1em;background:#222;color:#fff;font:18px system-ui,sans-serif' })), t.name);
  await page.evaluate((args) => window.chat(args), { width: WIDTH, page: sandbox + '/view.html', result });
  return page;
}

async function show(t, name, content, headers) {
  keep(name, content, headers);
  const { tool, result } = await call(name);
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  const page = await open(t, tool, result);
  return { page, view: page.frameLocator('iframe'), frame: () => page.frames()[1], result };
}

// The test is over. In a film its last screen stays a moment, to be seen.
async function shown(page) {
  if (films) await page.waitForTimeout(1500);
  else await page.context().close();
}

const line = (view, n) => view.getByRole('button', { name: `Line ${n}`, exact: true });
const composer = (view) => view.getByRole('form', { name: 'New comment' });

test('the agent shows the human a file to review, the human comments on its lines and finishes, and the agent reads the comments', async (t) => {
  const { page, view, result } = await show(t, 'notes.txt', 'one\ntwo\nthree\n');
  assert.match(result.content[0].text, /^notes\.txt is with the human for review in the annone viewer\. .*wait for that message/);
  await view.getByText('notes.txt', { exact: true }).waitFor();
  await view.getByText('three', { exact: true }).waitFor();
  await line(view, 2).click();
  await line(view, 3).click({ modifiers: ['Shift'] });
  await composer(view).getByLabel('Your comment').fill('why two?\nAnd why three?');
  assert.equal(await view.getByRole('button', { name: 'Finish review' }).isDisabled(), true, 'not while a comment is being written');
  await composer(view).getByRole('button', { name: 'Save' }).click();
  await view.getByRole('complementary', { name: 'Comments' }).getByText('why two?').waitFor();
  await view.getByRole('button', { name: 'Finish review' }).click();
  await view.getByText('Review finished. To review further, have the file shown again.').waitFor();
  const said = await page.evaluate(() => window.said.messages);
  assert.deepEqual(said.map((message) => [message.role, message.content[0].text]), [['user',
    'The review in the annone viewer is finished. The comments, each with its anchor:\n\n' +
    'file: notes.txt\ncomments:\n  - anchor:\n      lines: [2, 3]\n    body: |-\n      why two?\n      And why three?\n']]);
  await shown(page);
});

test('the human reaches from the view what annone is and its privacy policy', async (t) => {
  const { page, view } = await show(t, 'notes.txt', 'one\n');
  await view.getByRole('link', { name: `Powered by ${url.host}` }).click();
  await page.waitForFunction(() => window.said.links.length === 1);
  const [address] = await page.evaluate(() => window.said.links);
  assert.equal(address, url.origin + '/');
  // What the chat opens for the human, in a browser of theirs.
  const browserPage = await page.context().newPage();
  await browserPage.goto(address);
  await browserPage.getByRole('heading', { name: 'annone' }).waitFor();
  await browserPage.getByRole('link', { name: 'Privacy Policy' }).click();
  await browserPage.getByRole('heading', { name: 'annone Privacy Policy' }).waitFor();
  await browserPage.getByText('served for one hour after it is stored').waitFor();
  await browserPage.getByRole('link', { name: 'github.com/yacchin1205/annone/issues' }).waitFor();
  await browserPage.close();
  await shown(page);
});

test('the human sees a file of each kind the Server takes', async (t) => {
  const markdown = await show(t, 'report.md', '# Report\n\nA paragraph.\n');
  await markdown.view.getByRole('heading', { name: 'Report' }).waitFor();
  await shown(markdown.page);

  const image = await show(t, 'figure.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#def"/></svg>');
  await image.view.getByRole('img', { name: 'figure.svg' }).waitFor();
  await image.frame().waitForFunction(() => document.querySelector('img').naturalWidth === 400);
  await shown(image.page);

  const paper = await show(t, 'paper.pdf', pdf('Hello annone'));
  await paper.view.getByLabel('Find in the PDF').fill('annone');
  await paper.view.getByLabel('Find in the PDF').press('Enter');
  await paper.view.getByText('1 / 1', { exact: true }).waitFor();
  await shown(paper.page);

  // A video is read in parts, as a player asks for them.
  const video = await show(t, 'demo.webm', webm());
  await video.view.getByRole('article', { name: 'demo.webm' }).getByLabel('demo.webm').waitFor();
  await video.frame().waitForFunction(() => document.querySelector('video').videoWidth === 160 && document.querySelector('video').readyState >= 2);
  await video.frame().evaluate(() => new Promise((done) => {
    const media = document.querySelector('video');
    media.addEventListener('seeked', done, { once: true });
    media.currentTime = 1.5;
  }));
  await composer(video.view).getByText('Comment on at 0:01.5').waitFor();
  await shown(video.page);

  const notebook = await show(t, 'work.ipynb', JSON.stringify({ nbformat: 4, cells: [{ cell_type: 'code', source: 'print(1)', outputs: [{ output_type: 'stream', name: 'stdout', text: 'one\n' }] }] }));
  await notebook.view.getByText('print(1)', { exact: true }).waitFor();
  await notebook.view.getByText('one', { exact: true }).waitFor();
  await shown(notebook.page);
});

test('the agent is told why a file is not shown', async () => {
  keep('notes.txt', 'one\n');
  keep('unnamed.txt', 'one\n', { etag: undefined });
  keep('unsized.txt', 'one\n', { 'content-length': undefined });
  keep('LICENSE', 'MIT\n');
  for (const [name, address, why] of [
    ['notes.txt', 'http://files.chat.example/notes.txt', "the file's address is not https: http:"],
    ['absent.txt', undefined, 'fetching the file: HTTP 404'],
    ['unnamed.txt', undefined, "the file's address does not say which file it is: it gives no ETag"],
    ['unsized.txt', undefined, "the file's address does not say how large the file is"],
    ['LICENSE', undefined, 'annone does not show LICENSE: its name tells no kind of file annone shows'],
  ]) {
    const { result } = await call(name, address);
    assert.equal(result.isError, true, name);
    assert.equal(result.content[0].text, why, name);
  }
});

test('a file the Server keeps is served to the page of the chat alone, in parts where asked, and as nothing a browser would run or follow', async () => {
  keep('page.html', '<script>alert(1)</script>\n');
  keep('paper.pdf', pdf('Hello annone'));
  const text = (await call('page.html')).result._meta.annone;
  const paper = (await call('paper.pdf')).result._meta.annone;
  const ask = (address, headers) => real(address, { headers });
  assert.equal((await ask(text.url, {})).status, 403, 'a browser that opens the address by itself');
  assert.equal((await ask(text.url, { origin: 'https://other.example' })).status, 403, 'another site');
  const whole = await ask(text.url, { origin: sandbox });
  assert.deepEqual([whole.status, whole.headers.get('content-type'), whole.headers.get('x-content-type-options'), whole.headers.get('cache-control'), whole.headers.get('access-control-allow-origin'), await whole.text()],
    [200, 'text/plain; charset=utf-8', 'nosniff', 'private, no-store', sandbox, '<script>alert(1)</script>\n']);
  const part = await ask(text.url, { origin: sandbox, range: 'bytes=1-6' });
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 1-6/26', 'script']);
  const download = await ask(paper.url, { origin: sandbox });
  assert.deepEqual([download.status, download.headers.get('content-type'), download.headers.get('content-disposition')], [200, 'application/octet-stream', 'attachment']);
  await download.body.cancel();
});

test('a file shown again is the one the Server keeps, and a file changed where the chat keeps it is another', async () => {
  keep('notes.txt', 'one\n');
  const first = (await call('notes.txt')).result._meta.annone;
  const again = (await call('notes.txt')).result._meta.annone;
  assert.equal(again.hash, first.hash);
  assert.equal(again.url, first.url);
  keep('notes.txt', 'one\ntwo\n');
  const changed = (await call('notes.txt')).result._meta.annone;
  assert.notEqual(changed.hash, first.hash);
  assert.deepEqual(asked.filter((path) => path === '/notes.txt').length >= 3, true);
});
