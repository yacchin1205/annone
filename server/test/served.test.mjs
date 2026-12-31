// How the Server serves a file it keeps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { servedAs } from '../served.js';

test('a kept file is served as what it is shown as, and as nothing a browser would run or follow', () => {
  for (const [name, kind, type] of [
    ['notes.txt', 'text', 'text/plain; charset=utf-8'],
    ['page.html', 'text', 'text/plain; charset=utf-8'],
    ['report.md', 'markdown', 'text/plain; charset=utf-8'],
    ['work.ipynb', 'notebook', 'text/plain; charset=utf-8'],
    ['figure.PNG', 'image', 'image/png'],
    ['figure.svg', 'image', 'application/octet-stream'],
    ['paper.pdf', 'pdf', 'application/octet-stream'],
    ['demo.mp4', 'media', 'video/mp4'],
    ['talk.MP3', 'media', 'audio/mpeg'],
    ['bracket.stl', 'model', 'application/octet-stream'],
  ]) assert.equal(servedAs(name, kind), type, name);
  assert.throws(() => servedAs('LICENSE', 'image'), /no type to serve LICENSE under/);
});
