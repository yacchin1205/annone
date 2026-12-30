import { App } from '@modelcontextprotocol/ext-apps';
import { mediaType, memory, mount, said } from '../../viewer/index.js';
import { DOWNLOAD, servedAs } from '../served.js';
import { version } from '../../package.json';

// In a conversation the size is told to the chat as the content's up to a
// limit, not taken from the content alone: a long file would push the
// conversation away.
const app = new App({ name: 'annone', version }, {}, { autoResize: false });

// The limit: a laptop's screen is some 700 to 800 pixels high and a chat
// takes about 150 of them for its own bars, so up to this height the
// whole view is seen at once.
const HEIGHT = 600;

// How the chat displays the view. Out of the conversation's flow the room
// is the chat's to give, and the view fills it: see app.css.
let mode = 'inline';
let relabel = () => {};
function display(next) {
  mode = next;
  document.documentElement.dataset.display = mode;
  relabel();
  size();
}

let told = 0;
function size() {
  if (mode !== 'inline') return;
  const given = app.getHostContext()?.containerDimensions ?? {};
  document.documentElement.style.setProperty('--window', Math.min(HEIGHT, given.maxHeight ?? HEIGHT) + 'px');
  const height = Math.ceil(document.body.getBoundingClientRect().height);
  if (height === told) return;
  told = height;
  app.sendSizeChanged({ height });
}

function keep(state) {
  const viewState = app.getHostCapabilities()?.viewState;
  if (viewState && !viewState.readOnly) return app.setViewState({ version: 1, ...state });
  return Promise.resolve();
}

function finisher(name, store, { freeze, writing }) {
  const bar = document.createElement('div');
  bar.id = 'finish';
  const button = document.createElement('button');
  button.textContent = 'Finish review';
  const note = document.createElement('span');
  const UNSAVED = ' Save or cancel the comment you are writing first.';
  let sending = false;
  const ready = () => {
    if (sending || !button.isConnected) return;
    button.disabled = writing();
    // The note is written only when it changes: writing it is itself a
    // change under the comments, which this is called for.
    const told = button.disabled ? UNSAVED : note.textContent === UNSAVED ? '' : note.textContent;
    if (note.textContent !== told) note.textContent = told;
  };
  const comments = document.getElementById('comments');
  comments.addEventListener('input', ready);
  new MutationObserver(ready).observe(comments, { childList: true, subtree: true });
  const done = () => {
    freeze();
    button.remove();
    note.textContent = 'Review finished. To review further, have the file shown again.';
  };
  button.addEventListener('click', async () => {
    note.textContent = '';
    sending = true;
    button.disabled = true;
    const made = store.comments();
    const text = made.length
      ? 'The review in the annone viewer is finished. The comments, each with its place:\n\n' + said(name, made)
      : `The review of ${name} in the annone viewer is finished, with no comment.`;
    try {
      const result = await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
      if (result.isError) {
        note.textContent = ' The chat did not take the message.';
        sending = false;
        ready();
        return;
      }
      done();
      await keep({ comments: store.comments(), finished: true });
    } catch (err) {
      note.textContent = ' Not finished: ' + err.message;
      sending = false;
      ready();
    }
  });
  bar.append(button, note);
  document.getElementById('list').after(bar);
  return { done };
}

// What a chat makes of more room is its own, the whole window or a part
// beside the conversation: so the button names neither.
function widener() {
  const modes = app.getHostContext()?.availableDisplayModes ?? [];
  if (!modes.includes('fullscreen')) return;
  const button = document.createElement('button');
  button.id = 'wide';
  relabel = () => { button.textContent = mode === 'inline' ? 'Expand' : 'Collapse'; };
  button.addEventListener('click', async () => {
    display((await app.requestDisplayMode({ mode: mode === 'inline' ? 'fullscreen' : 'inline' })).mode);
  });
  relabel();
  document.querySelector('header').append(button);
}

// The file as the Server keeps and serves it, for the Viewer to show.
async function keptAt({ name, kind, url }) {
  if (!(await fetch(url, { headers: { range: 'bytes=0-0' } })).ok) throw new Error('the file is not kept');
  // An image served as a download is given its type back here.
  const retyped = kind === 'image' && servedAs(name, kind) === DOWNLOAD;
  return {
    name,
    kind,
    text: async () => (await fetch(url)).text(),
    url: retyped ? URL.createObjectURL(new Blob([await (await fetch(url)).arrayBuffer()], { type: mediaType(name) })) : url,
    // The Server serves a file to this page alone, which it tells by the
    // origin a browser gives when it is asked to.
    crossOrigin: 'anonymous',
    pdf: () => ({ url }),
  };
}

function fail(message) {
  document.body.replaceChildren(Object.assign(document.createElement('p'), { className: 'other', textContent: message }));
}

app.ontoolresult = async (result) => {
  const file = result._meta?.annone;
  if (!file) {
    const told = result.content?.find((c) => c.type === 'text')?.text;
    fail(told ?? 'The tool gave no file to show.');
    return;
  }
  let kept;
  try {
    kept = await keptAt(file);
  } catch (err) {
    fail('annone keeps a file for an hour, and this one is no longer there. Have it shown again.');
    return;
  }
  try {
    const saved = app.getHostContext()?.viewState;
    const before = saved?.version === 1 ? saved : { comments: [], finished: false };
    const store = memory({
      kept: before.comments,
      changed: (comments) => {
        keep({ comments, finished: false }).catch(() => {});
      },
    });
    const viewer = await mount({
      file: kept,
      host: { reviews: store.reviews, pdfjs: file.pdfjs },
    });
    const bar = finisher(file.name, store, viewer);
    if (before.finished) bar.done();
    widener();
  } catch (err) {
    fail('The file could not be shown: ' + err.message);
  }
};

fail('Waiting for the file…');
// The chat may change the display itself, by a control of its own.
app.onhostcontextchanged = () => display(app.getHostContext()?.displayMode ?? mode);
app.connect().then(() => {
  display(app.getHostContext()?.displayMode ?? mode);
  new ResizeObserver(size).observe(document.body);
});
