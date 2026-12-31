// An application that uses the Viewer as any would, for the tests to drive:
// it keeps the comments, as an application does, and records every signal
// the Viewer sends it. It is served to the browser as it is written, with
// the Viewer beside it as the one file the package gives out: no bundler.
import { Viewer } from './annone.js';

Viewer.pdfjs = '/pdfjs/';
Viewer.reviewTool = location.origin + '/';

window.kindOf = (name) => Viewer.kindOf(name);

window.show = async ({ name, base64, type, kind, hash, comments, permission, links }) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const file = { name, kind, hash, url: URL.createObjectURL(new Blob([bytes], { type })) };
  let kept = comments;
  window.signals = [];
  window.kept = () => kept;
  let written = [];
  const viewer = await Viewer.show(document.getElementById('place'), file, kept, permission, {
    resolveLink: (path, use) => links[`${use} ${path}`],
  }, written);
  const keep = (signal, change) => (data) => {
    window.signals.push({ signal, ...data });
    kept = change(data);
    viewer.setComments(kept);
  };
  viewer.on({
    commentAdded: keep('commentAdded', ({ anchor, body }) => [...kept, { id: 'c' + (kept.length + 1), time: '2026-12-30T10:00:00Z', fileHash: hash, anchor, body, resolved: false }]),
    commentRevised: keep('commentRevised', ({ id, body }) => kept.map((comment) => (comment.id === id ? { ...comment, body } : comment))),
    commentRemoved: keep('commentRemoved', ({ id }) => kept.filter((comment) => comment.id !== id)),
    commentResolved: keep('commentResolved', ({ id, resolved }) => kept.map((comment) => (comment.id === id ? { ...comment, resolved } : comment))),
    unsavedCommentChanged: (data) => { window.signals.push({ signal: 'unsavedCommentChanged', ...data }); },
    unsavedHandwritingChanged: (data) => { window.signals.push({ signal: 'unsavedHandwritingChanged', ...data }); },
    // What the human wrote by hand is the application's to keep, as the
    // comments are: here it is kept, and its bytes are there to be read.
    handwritingAdded: async ({ picture }) => {
      window.signals.push({ signal: 'handwritingAdded', type: picture.type, bytes: Array.from(new Uint8Array(await picture.arrayBuffer())) });
      written = [...written, { id: 'w' + (written.length + 1), time: '2026-12-31T10:00:00Z', fileHash: hash, picture }];
      viewer.setHandwritings(written);
    },
    handwritingRemoved: ({ id }) => {
      window.signals.push({ signal: 'handwritingRemoved', id });
      written = written.filter((one) => one.id !== id);
      viewer.setHandwritings(written);
    },
  });
  window.viewer = viewer;
  // A control of the application's own, for the Viewer to place.
  window.addTool = (label) => {
    const tool = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    tool.addEventListener('click', () => { tool.textContent = label + ', pressed'; });
    viewer.addTool(tool);
  };
};
