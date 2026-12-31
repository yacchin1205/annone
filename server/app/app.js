import { App } from '@modelcontextprotocol/ext-apps';
import { Document, isScalar, visit } from 'yaml';
import { Viewer } from 'annone';
import { DOWNLOAD, servedAs } from '../served.js';
import { version } from '../package.json';

// In a conversation the size is told to the chat as the content's up to a
// limit, not taken from the content alone: a long file would push the
// conversation away.
const app = new App({ name: 'annone', version }, {}, { autoResize: false });

// The limit: a laptop's screen is some 700 to 800 pixels high and a chat
// takes about 150 of them for its own bars, so up to this height the
// whole view is seen at once.
const HEIGHT = 600;

// How the chat displays the view is kept on the page's root, where app.css
// reads it: out of the conversation's flow the room is the chat's to give,
// and the view fills it.
const root = document.documentElement;
root.dataset.display = 'inline';
let relabel = () => {};
function display(mode) {
  root.dataset.display = mode;
  relabel();
  size();
}

let told = 0;
function size() {
  if (root.dataset.display !== 'inline') return;
  const given = app.getHostContext()?.containerDimensions ?? {};
  root.style.setProperty('--window', Math.min(HEIGHT, given.maxHeight ?? HEIGHT) + 'px');
  const height = Math.ceil(document.body.getBoundingClientRect().height);
  if (height === told) return;
  told = height;
  app.sendSizeChanged({ height });
}

// What the chat keeps with the view, to show it again as it was.
async function keep(state) {
  const viewState = app.getHostCapabilities()?.viewState;
  if (viewState && !viewState.readOnly) await app.setViewState(state);
}

function notice(message) {
  document.body.replaceChildren(Object.assign(document.createElement('p'), { className: 'notice', textContent: message }));
}

// The review as the agent reads it: the comments in YAML, each with its
// anchor, a list of numbers on one line as a human would write it.
function review(name, comments) {
  const document = new Document({ file: name, comments: comments.map(({ anchor, body }) => ({ anchor, body })) });
  visit(document, {
    Seq(key, node) {
      if (node.items.every(isScalar)) node.flow = true;
    },
  });
  return document.toString({ flowCollectionPadding: false });
}

const base64 = async (blob) => {
  let text = '';
  for (const byte of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(byte);
  return btoa(text);
};

// The file as the Server keeps and serves it, for the Viewer to show.
async function keptAt({ name, kind, hash, url }) {
  if (!(await fetch(url, { headers: { range: 'bytes=0-0' } })).ok) throw new Error('the file is not kept');
  // An SVG is served as a download: the page gives it its type back, in an
  // address that holds the image itself, since a chat lets no image load
  // from an address the page made for one.
  if (kind === 'image' && servedAs(name, kind) === DOWNLOAD) {
    const image = new Blob([await (await fetch(url)).arrayBuffer()], { type: 'image/svg+xml' });
    url = await new Promise((done) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => done(reader.result));
      reader.readAsDataURL(image);
    });
  }
  return { name, kind, hash, url };
}

async function show(file, before) {
  let comments = before.comments;
  let finished = before.finished;
  let drafting = false;
  let handwriting = false;
  let sending = false;
  // What the human wrote on the file by hand, to be handed to the agent
  // with the review.
  let written = [];
  const permission = () => ({ commenting: !finished, resolving: false, copying: false, handwriting: !finished });

  const place = Object.assign(document.createElement('div'), { id: 'place' });
  const bar = Object.assign(document.createElement('div'), { id: 'bar' });
  const finish = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Finish review' });
  const note = Object.assign(document.createElement('span'), { id: 'note' });
  note.setAttribute('role', 'status');
  // Where the human learns whose service this is, and reads its privacy
  // policy. A link in a chat's frame goes nowhere by itself: the chat is
  // asked to open it.
  const service = new URL(file.url).origin;
  const about = Object.assign(document.createElement('a'), { id: 'about', href: service + '/', textContent: 'Powered by ' + new URL(service).host });
  about.addEventListener('click', async (event) => {
    event.preventDefault();
    const { isError } = await app.openLink({ url: about.href });
    if (isError) note.textContent = `The chat did not open ${about.href}`;
  });
  bar.append(finish, note, about);
  document.body.replaceChildren(place, bar);

  Viewer.pdfjs = file.pdfjs;
  Viewer.reviewTool = service + '/';
  const viewer = await Viewer.show(place, await keptAt(file), comments, permission(), { resolveLink: () => undefined }, written);

  const UNSAVED = 'Save or cancel the comment you are writing first.';
  const UNSENT = 'Send what you are writing by hand from your device first, or end writing by hand.';
  const DONE = 'Review finished. To review further, have the file shown again.';
  const ready = () => {
    finish.disabled = drafting || handwriting || sending;
    if (drafting) note.textContent = UNSAVED;
    else if (handwriting) note.textContent = UNSENT;
    else if ([UNSAVED, UNSENT].includes(note.textContent)) note.textContent = '';
  };
  const done = () => {
    finish.remove();
    note.textContent = DONE;
  };
  if (finished) done();

  const change = (next) => {
    comments = next;
    viewer.setComments(comments);
    keep({ comments, finished });
  };
  viewer.on({
    commentAdded: ({ anchor, body }) => change([...comments, { id: crypto.randomUUID(), time: new Date().toISOString(), fileHash: file.hash, anchor, body, resolved: false }]),
    commentRevised: ({ id, body }) => change(comments.map((comment) => (comment.id === id ? { ...comment, body } : comment))),
    commentRemoved: ({ id }) => change(comments.filter((comment) => comment.id !== id)),
    commentResolved: ({ id, resolved }) => change(comments.map((comment) => (comment.id === id ? { ...comment, resolved } : comment))),
    unsavedCommentChanged: ({ present }) => {
      drafting = present;
      ready();
    },
    unsavedHandwritingChanged: ({ present }) => {
      handwriting = present;
      ready();
    },
    handwritingAdded: ({ picture }) => {
      written = [...written, { id: crypto.randomUUID(), time: new Date().toISOString(), fileHash: file.hash, picture }];
      viewer.setHandwritings(written);
    },
    handwritingRemoved: ({ id }) => {
      written = written.filter((one) => one.id !== id);
      viewer.setHandwritings(written);
    },
  });

  finish.addEventListener('click', async () => {
    note.textContent = '';
    sending = true;
    ready();
    const pictured = written.length === 0 ? '' : written.length === 1
      ? 'A picture follows: the file as the human saw it, with what they wrote on it by hand.'
      : `${written.length} pictures follow: the file as the human saw it, with what they wrote on it by hand.`;
    const text = comments.length
      ? 'The review in the annone viewer is finished. The comments, each with its anchor:\n\n' + review(file.name, comments) + (pictured && '\n' + pictured)
      : pictured
        ? `The review of ${file.name} in the annone viewer is finished. ${pictured}`
        : `The review of ${file.name} in the annone viewer is finished, with no comment.`;
    let result;
    try {
      const pictures = await Promise.all(written.map(async ({ picture }) => ({ type: 'image', data: await base64(picture), mimeType: picture.type })));
      result = await app.sendMessage({ role: 'user', content: [{ type: 'text', text }, ...pictures] });
    } catch (err) {
      note.textContent = 'Not finished: ' + err.message;
      sending = false;
      ready();
      return;
    }
    if (result.isError) {
      note.textContent = 'The chat did not take the message.';
      sending = false;
      ready();
      return;
    }
    finished = true;
    viewer.setPermission(permission());
    done();
    await keep({ comments, finished });
  });

  // What a chat makes of more room is its own, the whole window or a part
  // beside the conversation: so the button names neither.
  if ((app.getHostContext()?.availableDisplayModes ?? []).includes('fullscreen')) {
    const wide = Object.assign(document.createElement('button'), { type: 'button' });
    relabel = () => { wide.textContent = root.dataset.display === 'inline' ? 'Expand' : 'Collapse'; };
    wide.addEventListener('click', async () => {
      display((await app.requestDisplayMode({ mode: root.dataset.display === 'inline' ? 'fullscreen' : 'inline' })).mode);
    });
    relabel();
    viewer.addTool(wide);
  }
}

app.ontoolresult = async (result) => {
  const file = result._meta?.annone;
  if (!file) {
    notice(result.content?.find((c) => c.type === 'text')?.text ?? 'The tool gave no file to show.');
    return;
  }
  const saved = app.getHostContext()?.viewState;
  try {
    await show(file, saved ?? { comments: [], finished: false });
  } catch (err) {
    notice(err.message === 'the file is not kept'
      ? 'annone keeps a file for an hour, and this one is no longer there. Have it shown again.'
      : 'The file could not be shown: ' + err.message);
  }
};

notice('Waiting for the file…');
// The chat may change the display itself, by a control of its own.
app.onhostcontextchanged = () => display(app.getHostContext()?.displayMode ?? root.dataset.display);
app.connect().then(() => {
  display(app.getHostContext()?.displayMode ?? root.dataset.display);
  new ResizeObserver(size).observe(document.body);
});
