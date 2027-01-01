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
import { bracket, pdf, webm } from '../../test/files.mjs';
import { sameAsDrawn, drawnNow } from '../../test/as-drawn.mjs';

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

// A picture that is drawn has pixels: one that is not is clear all through.
async function expectDrawn(picture) {
  for (let i = 0; i < 50; i++) {
    if (await picture.evaluate((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value !== 0))) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail('the picture is not drawn');
}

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
  // A chat makes a policy for the frame of what the page says it loads
  // from: for images, as ChatGPT was seen to, with no image of an address
  // the page made for itself.
  const images = `img-src 'self' data: ${view._meta.ui.csp.resourceDomains.join(' ')}`;
  await page.route(sandbox + '/**', (route) => route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': images }, body: view.text }));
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

test('the human writes on the file by hand, on a device of theirs suited to it, and the agent in the chat sees what they wrote', async (t) => {
  const { page, view } = await show(t, 'notes.txt', 'one\ntwo\nthree\n');
  await view.getByText('three', { exact: true }).waitFor();
  await view.getByRole('button', { name: 'Write by hand' }).click();
  const panel = view.getByRole('complementary', { name: 'Writing by hand' });
  await panel.getByRole('img', { name: 'The code for the device to read' }).waitFor();
  // The code is the address a device opens: here it is taken as a link.
  const address = await panel.getByRole('link', { name: 'Or open the page to write on in this browser' }).getAttribute('href');
  assert.ok(address.startsWith(url.origin + '/write#'), address);

  // The device: another browser, with nothing of the chat's.
  const tablet = await (await browser.newContext({ viewport: { width: 820, height: 1100 }, hasTouch: true })).newPage();
  await tablet.goto(address);
  assert.equal(new URL(tablet.url()).hash, '', 'the address is not kept with the page');
  // The device has nothing until the human says in the view that it is theirs.
  await tablet.getByText('Joined. Now choose “Send to this device” in the review.').waitFor();
  await panel.getByRole('button', { name: 'Send to this device' }).click();
  await tablet.getByText('Write on it by hand, then send it.').waitFor();
  await panel.getByText('Your device has the part of the file to write on.').waitFor();
  // The human writes: a stroke across the file as it is seen.
  const sheet = await tablet.locator('#sheet').boundingBox();
  await tablet.mouse.move(sheet.x + 60, sheet.y + 60);
  await tablet.mouse.down();
  for (let i = 1; i <= 20; i++) await tablet.mouse.move(sheet.x + 60 + i * 12, sheet.y + 60 + Math.sin(i / 3) * 25);
  await tablet.mouse.up();
  // Clearing is taken back as a stroke is.
  await tablet.getByRole('button', { name: 'Clear' }).click();
  assert.equal(await tablet.getByRole('button', { name: 'Send', exact: true }).isDisabled(), true, 'nothing to send once cleared');
  await tablet.getByRole('button', { name: 'Undo' }).click();
  // Sending ends the writing on this part, so it is asked about first.
  assert.equal(await tablet.getByRole('button', { name: 'Send it' }).isVisible(), false, 'not asked before the human sends');
  await tablet.getByRole('button', { name: 'Send', exact: true }).click();
  await tablet.getByRole('dialog', { name: 'Send it to the review? After that it cannot be changed here.' }).waitFor();
  // They think of one thing more to write, and send after that.
  await tablet.getByRole('button', { name: 'Keep writing' }).click();
  assert.equal(await tablet.getByRole('dialog').isVisible(), false);
  await tablet.getByRole('button', { name: 'Send', exact: true }).click();
  await tablet.getByRole('button', { name: 'Send it' }).click();
  await tablet.getByText('Sent: it is with the review now.').waitFor();
  assert.equal(await tablet.getByRole('button', { name: 'Undo' }).isDisabled(), true, 'what is sent is not changed here');

  // What they wrote is in the view, and goes to the agent with the review.
  const listed = panel.getByRole('img', { name: 'Written by hand, 1' });
  await listed.waitFor();
  // It is the picture itself that they see, under the chat's policy too.
  await expectDrawn(listed);
  // A code is there again, for the human to write on another part.
  await panel.getByRole('img', { name: 'The code for the device to read' }).waitFor();
  await view.getByRole('button', { name: 'Finish review' }).click();
  await view.getByText('Review finished. To review further, have the file shown again.').waitFor();
  const [message] = await page.evaluate(() => window.said.messages);
  assert.deepEqual(message.content.map((block) => [block.type, block.text ?? block.mimeType]), [
    ['text', 'The review of notes.txt in the annone viewer is finished. A picture follows: the file as the human saw it, with what they wrote on it by hand.'],
    ['image', 'image/jpeg'],
  ]);
  // The picture is the file with the stroke on it: the text's dark, and
  // the ink's red.
  const [dark, red] = await page.evaluate(async (data) => {
    const picture = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + data)).blob());
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const c = canvas.getContext('2d');
    c.drawImage(picture, 0, 0);
    const pixels = c.getImageData(0, 0, picture.width, picture.height).data;
    let dark = 0, red = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 100 && pixels[i + 1] < 100 && pixels[i + 2] < 100) dark += 1;
      if (pixels[i] > 180 && pixels[i + 1] < 80 && pixels[i + 2] < 80) red += 1;
    }
    return [dark, red];
  }, message.content[1].data);
  assert.ok(dark > 100, `the file's text is in the picture: ${dark}`);
  assert.ok(red > 100, `what was written is in the picture: ${red}`);
  await tablet.context().close();
  await shown(page);
});

test('the human leaves writing by hand while their device writes, and the writing ends there', async (t) => {
  const { page, view } = await show(t, 'notes.txt', 'one\ntwo\nthree\n');
  await view.getByText('three', { exact: true }).waitFor();
  await view.getByRole('button', { name: 'Write by hand' }).click();
  const panel = view.getByRole('complementary', { name: 'Writing by hand' });
  const tablet = await (await browser.newContext({ viewport: { width: 820, height: 1100 }, hasTouch: true })).newPage();
  await tablet.goto(await panel.getByRole('link', { name: 'Or open the page to write on in this browser' }).getAttribute('href'));
  // The device has nothing until the human says in the view that it is theirs.
  await tablet.getByText('Joined. Now choose “Send to this device” in the review.').waitFor();
  await panel.getByRole('button', { name: 'Send to this device' }).click();
  await tablet.getByText('Write on it by hand, then send it.').waitFor();
  await panel.getByText('Your device has the part of the file to write on.').waitFor();
  // What the device has written would be lost: the human is asked, keeps
  // it, and then ends it after all.
  // The review is not finished over what the device has not sent back.
  assert.equal(await view.getByRole('button', { name: 'Finish review' }).isDisabled(), true, 'not while the device writes');
  await view.getByRole('button', { name: 'Write by hand' }).click();
  await panel.getByText('Leaving writing by hand ends it there, and what is written there is lost.').waitFor();
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await panel.getByText('Your device has the part of the file to write on.').waitFor();
  await view.getByRole('button', { name: 'Write by hand' }).click();
  await panel.getByRole('button', { name: 'End writing by hand' }).click();
  await view.getByRole('complementary', { name: 'Comments' }).waitFor();
  await tablet.getByText('Writing by hand was ended in the review.').waitFor();
  assert.equal(await view.getByRole('button', { name: 'Finish review' }).isDisabled(), false);
  assert.equal(await tablet.getByRole('button', { name: 'Send', exact: true }).isDisabled(), true);
  await tablet.context().close();
  await shown(page);
});

test('the human writes on a model by hand in a chat, and their device is handed the three views as the chat shows them', async (t) => {
  const { page, view } = await show(t, 'bracket.stl', bracket());
  const model = view.getByRole('article', { name: 'bracket.stl' });
  await view.getByRole('button', { name: 'Three views' }).click();
  await view.getByText('Front: X →, Z ↑', { exact: true }).waitFor();
  await view.getByRole('button', { name: 'Write by hand' }).click();
  const panel = view.getByRole('complementary', { name: 'Writing by hand' });
  const tablet = await (await browser.newContext({ viewport: { width: 820, height: 1100 }, hasTouch: true })).newPage();
  await tablet.goto(await panel.getByRole('link', { name: 'Or open the page to write on in this browser' }).getAttribute('href'));
  // What the human sees as they send it: the three views, each with its
  // name, as large as the conversation lets them be.
  const send = panel.getByRole('button', { name: 'Send to this device' });
  await send.waitFor();
  const saw = await drawnNow(page, view.locator('.model-view'), model);
  await send.click();
  await tablet.getByText('Write on it by hand, then send it.').waitFor();
  // That is what the device has before it.
  const handed = await tablet.evaluate(async () => {
    const picture = await (await fetch(document.querySelector('#sheet img').src)).blob();
    return { type: picture.type, bytes: Array.from(new Uint8Array(await picture.arrayBuffer())) };
  });
  await sameAsDrawn(page, new Blob([new Uint8Array(handed.bytes)], { type: handed.type }), saw);
  await tablet.context().close();
  await shown(page);
});

test('the human reaches from the view what annone is, how it is added to a chat, and its privacy policy, and reads the first two in Japanese too', async (t) => {
  const { page, view } = await show(t, 'notes.txt', 'one\n');
  // The view takes its height once the file is in it, and the link moves
  // with that: the human reaches for it when the file is there.
  await view.getByText('one', { exact: true }).waitFor();
  await view.getByRole('link', { name: `Powered by ${url.host}` }).click();
  await page.waitForFunction(() => window.said.links.length === 1);
  const [address] = await page.evaluate(() => window.said.links);
  assert.equal(address, url.origin + '/');
  // What the chat opens for the human, in a browser of theirs.
  const browserPage = await page.context().newPage();
  await browserPage.goto(address);
  await browserPage.getByRole('heading', { name: 'annone Server' }).waitFor();
  // How it is added, as the README says it, and the demo video behind its picture.
  await browserPage.getByRole('heading', { name: 'Adding annone to ChatGPT' }).waitFor();
  await browserPage.getByText('https://annone.opeco.link/mcp').waitFor();
  const demo = browserPage.getByRole('link', { name: /^Demo video/ });
  assert.equal(await demo.getAttribute('href'), 'https://youtu.be/BeC80-HCApY');
  await browserPage.waitForFunction(() => document.querySelector('a img').naturalWidth > 0);
  // The part for developers is the README's, not the page's.
  assert.equal(await browserPage.getByRole('heading', { name: 'For developers' }).count(), 0);
  await browserPage.getByRole('link', { name: '日本語' }).click();
  await browserPage.getByRole('heading', { name: 'ChatGPT に annone を追加する' }).waitFor();
  await browserPage.getByText('https://annone.opeco.link/mcp').waitFor();
  assert.equal(await browserPage.getByRole('link', { name: /^デモ動画/ }).getAttribute('href'), 'https://youtu.be/BeC80-HCApY');
  await browserPage.getByRole('link', { name: 'English' }).click();
  await browserPage.getByRole('heading', { name: 'Adding annone to ChatGPT' }).waitFor();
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

  // A model for a 3D printer, here a pyramid written out in words, is
  // drawn by a part of the viewer that the page takes from the Server.
  const facet = (normal, ...corners) => `facet normal ${normal}\nouter loop\n${corners.map((corner) => `vertex ${corner}\n`).join('')}endloop\nendfacet\n`;
  const pyramid = `solid pyramid\n${facet('0 0 -1', '0 0 0', '0 10 0', '10 0 0')}${facet('0 -1 0', '0 0 0', '10 0 0', '0 0 10')}${facet('-1 0 0', '0 0 0', '0 0 10', '0 10 0')}${facet('1 1 1', '10 0 0', '0 10 0', '0 0 10')}endsolid pyramid\n`;
  const model = await show(t, 'pyramid.stl', pyramid);
  await model.view.getByRole('article', { name: 'pyramid.stl' }).locator('canvas').waitFor();
  await model.view.getByText('Z', { exact: true }).waitFor();
  await model.view.getByRole('button', { name: 'Three views' }).click();
  await model.view.getByText('Front: X →, Z ↑', { exact: true }).waitFor();
  // In a conversation the view is as high as the file needs, and a model
  // has no height of its own: it is in the room there is for the file,
  // all of its three views, none cut off.
  const places = (...of) => model.frame().evaluate((names) => names.map((what) => {
    const at = document.querySelector(what).getBoundingClientRect();
    return { top: Math.round(at.top), bottom: Math.round(at.bottom) };
  }), of);
  const within = ([inner, outer], what) => assert.ok(inner.top >= outer.top && inner.bottom <= outer.bottom && inner.bottom - inner.top >= 120, `${what} is at ${JSON.stringify(inner)}, and its room at ${JSON.stringify(outer)}`);
  within(await places('article canvas', 'article'), 'the model');
  // Writing by hand, the code is in sight whole, for the device to read,
  // and the model gives way to it and is whole still.
  await model.view.getByRole('button', { name: 'Write by hand' }).click();
  await model.view.getByRole('img', { name: 'The code for the device to read' }).waitFor();
  within(await places('aside.hand canvas', 'aside.hand'), 'the code');
  within(await places('article canvas', 'article'), 'the model beside the code');
  await shown(model.page);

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
