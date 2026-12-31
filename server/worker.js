import { createHash } from 'node:crypto';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Viewer } from 'annone';
import { version } from './package.json';
import { SERVER } from './address.js';
import { review, SEALED, SEALED_MS } from './review/relay.js';
import { DOWNLOAD, servedAs } from './served.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import viewer from './dist/app.html';

// A chat keeps the viewer's page under its name. The number in the name
// is of what the page and a tool's result agree on, and is raised by hand
// when a page of before could not show a result of now: a page changed in
// any other way keeps its name, and a chat takes it within the hour.
const UI = 'ui://annone/viewer-2.html';
// The kinds of file the Server takes. One the Viewer would only take a
// comment on as a whole is refused: in a chat the human would have nothing
// before them to review.
const TAKEN = ['text', 'markdown', 'image', 'pdf', 'media', 'notebook', 'model'];

const MAX_BYTES = 100 * 1024 * 1024;
const KEPT_MS = 60 * 60 * 1000;

const fresh = (object) => Date.now() - object.uploaded.getTime() < KEPT_MS;

// keep has the file of an address in the bucket, and takes it in only
// when it is not there. What says which file it is is not the address,
// which names one file in any number of ways, but the ETag the address
// gives the file: so one file is taken from where it is once an hour,
// however it is asked for, and nobody has a third party's server send a
// file over and over through this one. What is kept is not the file as
// such but what annone shows it as: its kind is told by its name, it is
// served as that kind alone, and a file of a kind the Server does not take
// is refused.
async function keep(downloadUrl, name, own, bucket) {
  const url = new URL(downloadUrl);
  if (url.protocol !== 'https:') {
    throw new Error(`the file's address is not https: ${url.protocol}`);
  }
  // annone takes no file from itself or from the other names of its zone.
  const zone = own.slice(own.indexOf('.') + 1);
  if (url.hostname === zone || url.hostname.endsWith('.' + zone)) {
    throw new Error(`the file's address is one of ${zone}`);
  }
  const response = await fetch(url, { redirect: 'manual' });
  // An address that gives a chat's file says which file it is and how
  // large: so a file is refused, or found to be here already, before any
  // of it is taken in.
  const refuse = async (why) => {
    await response.body?.cancel();
    throw new Error(why);
  };
  if (!response.ok) await refuse(`fetching the file: HTTP ${response.status}`);
  const etag = response.headers.get('etag');
  if (etag === null) await refuse("the file's address does not say which file it is: it gives no ETag");
  const length = response.headers.get('content-length');
  if (length === null) await refuse("the file's address does not say how large the file is");
  const size = Number(length);
  if (size > MAX_BYTES) await refuse(`the file is ${size} bytes; annone shows up to ${MAX_BYTES}`);
  const kind = Viewer.kindOf(name);
  if (!TAKEN.includes(kind)) await refuse(`annone does not show ${name}: its name tells no kind of file annone shows`);
  // The name is in the key only by what it makes of the file: the kind it
  // is shown as and the type it is served as.
  const type = servedAs(name, kind);
  const key = createHash('sha256').update([url.origin, etag, kind, type].join('\n')).digest('hex');
  const kept = await bucket.head(key);
  if (kept && fresh(kept)) {
    await response.body.cancel();
    return { key, kind };
  }
  await bucket.put(key, response.body.pipeThrough(new FixedLengthStream(size)), { httpMetadata: { contentType: type } });
  return { key, kind };
}

// The origin a chat runs the viewer's page under: ChatGPT makes it of the
// address of the MCP server the page came from.
function pageOrigin(server) {
  return `https://mcp-endpoint-${createHash('sha256').update(server).digest('hex').slice(0, 32)}.web-sandbox.oaiusercontent.com`;
}

// A kept file is for the viewer's page alone: a browser says which page
// asks, and one that opens the address by itself, or another site that
// embeds it, is not that page.
async function serve(request, bucket, page, key) {
  if (request.headers.get('origin') !== page) {
    return new Response(null, { status: 403 });
  }
  const object = /^[0-9a-f]{64}$/.test(key) ? await bucket.get(key, { range: request.headers }) : null;
  if (!object || !fresh(object)) {
    return new Response(null, { status: 404, headers: { 'access-control-allow-origin': page } });
  }
  const headers = new Headers({
    'accept-ranges': 'bytes',
    'access-control-allow-origin': page,
    'access-control-expose-headers': 'accept-ranges, content-range',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  });
  object.writeHttpMetadata(headers);
  if (headers.get('content-type') === DOWNLOAD) headers.set('content-disposition', 'attachment');
  // A request for a range is answered as one, the range of the whole file
  // too: a player that is answered otherwise takes the file for one it
  // cannot move about in.
  if (!request.headers.has('range')) {
    headers.set('content-length', String(object.size));
    return new Response(object.body, { headers });
  }
  const { offset, length } = object.range;
  headers.set('content-length', String(length));
  headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
  return new Response(object.body, { status: 206, headers });
}

const AFTER = 'The human now reviews it: they point at places in it and write comments. They may also write on it by hand. When they finish the review, a message comes with their comments as YAML, each with its anchor, and with pictures of the file as they saw it with what they wrote on it by hand, or saying that they left none: wait for that message instead of asking what to change, and do not review the file yourself in their place. Show one file at a time: a human reviews one thing at a time, so show another file only after the message that this review is finished.';

// What an anchor says, for the agent that reads a review: the Viewer's
// definition of a place, docs/model/viewer/interface.svg, in words.
const ANCHOR = 'The anchor of a comment is the place it is on. In a text or a Markdown file it is `lines: [first, last]`, counted from 1. In an image it is `point: [x, y]` or `rect: [x, y, width, height]`, in fractions of the picture from its left and its top. In a PDF it is `page`, counted from 1, with `point` or `rect` as in an image, and with a rect `quote`, the text under it where there is some. In a video or a sound it is `time`, in seconds. In a notebook it is `cell`, counted from 1, and `part`: `source` with `lines` of the source of the cell, or `output` with `output`, counted from 1 in the cell, and `lines` of that output where it is text.';

function shown(origin, name, { key, kind }) {
  return {
    content: [{ type: 'text', text: `${name} is with the human for review in the annone viewer. ${AFTER}` }],
    _meta: { annone: { name, kind, hash: key, url: `${origin}/files/${key}`, pdfjs: origin + '/pdfjs/' } },
  };
}

function newServer(origin, env) {
  const server = new McpServer({ name: 'annone', version });
  // The viewer loads the file and PDF.js from this server, and nothing
  // from anywhere else.
  const csp = { connectDomains: [origin], resourceDomains: [origin] };
  const page = (uri) => ({ contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: viewer.replaceAll(SERVER, origin), _meta: { ui: { csp } } }] });
  registerAppResource(server, 'annone-viewer', UI, {}, async () => page(UI));
  // A chat that knows the page by an earlier name, from when it last read
  // the tools, asks for it under that name: it gets the page there is now,
  // not a refusal that leaves it with nothing to show.
  server.registerResource('annone-viewer-earlier', new ResourceTemplate('ui://annone/{page}', { list: undefined }), { mimeType: RESOURCE_MIME_TYPE }, async (uri) => page(uri.href));
  registerAppTool(server, 'show_file_for_review', {
    title: 'Show a file for review',
    description: `Shows a file to the human for their review in the annone viewer, where they point at places in it and comment. It shows a text, a Markdown file, an image, a PDF, a video or a sound, a Jupyter notebook, and a 3D model in an STL file, which it tells by the file's name. Use it for a file made or uploaded in this conversation that the human is to look over. ${AFTER} ${ANCHOR}`,
    inputSchema: {
      file: z.object({
        download_url: z.string(),
        file_id: z.string(),
        mime_type: z.string().optional(),
        file_name: z.string().optional(),
      }).describe('The file to show.'),
    },
    _meta: { ui: { resourceUri: UI }, 'openai/fileParams': ['file'] },
  }, async ({ file }) => {
    const name = file.file_name ?? file.file_id;
    return shown(origin, name, await keep(file.download_url, name, new URL(origin).hostname, env.FILES));
  });
  return server;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname.startsWith('/files/')) {
      return serve(request, env.FILES, pageOrigin(url.origin + '/mcp'), url.pathname.slice('/files/'.length));
    }
    if (url.pathname.startsWith('/review/')) {
      return review(request, env.FILES, url.pathname.slice('/review/'.length));
    }
    if (url.pathname !== '/mcp') {
      return new Response(null, { status: 404 });
    }
    const server = newServer(url.origin, env);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
  // R2 removes by itself after days at the least: the hour is kept here.
  async scheduled(controller, env) {
    let cursor;
    do {
      const listed = await env.FILES.list({ cursor });
      // A sealed picture nobody took is gone sooner than the rest.
      const kept = (object) => (object.key.startsWith(SEALED) ? Date.now() - object.uploaded.getTime() < SEALED_MS : fresh(object));
      const old = listed.objects.filter((object) => !kept(object)).map((object) => object.key);
      if (old.length) await env.FILES.delete(old);
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  },
};
