// What the parts of the Viewer say of themselves in their comments, for the
// parts that need no browser to be asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extension } from '../extension.js';
import { Viewer } from '../index.js';
import markdownit from 'markdown-it';
import { resolved, sourceLines } from '../renderers/markdown.js';
import { terminalText } from '../renderers/notebook.js';
import { linesOf } from '../renderers/text.js';

test('the extension of a name is in lower case, with its dot, and is none where the name has none', () => {
  for (const [name, expected] of [
    ['notes.txt', '.txt'],
    ['figure.PNG', '.png'],
    ['archive.tar.gz', '.gz'],
    ['docs/v1.2/notes.md', '.md'],
    ['LICENSE', ''],
    ['dir.d/notes', ''],
  ]) assert.equal(extension(name), expected, name);
});

test('a kind is told by the name of a file, whatever its case, and a name that tells none is of the kind not shown', () => {
  for (const [name, expected] of [
    ['figure.PNG', 'image'],
    ['demo.mp4', 'media'],
    ['talk.MP3', 'media'],
    ['paper.pdf', 'pdf'],
    ['bracket.STL', 'model'],
    ['work.ipynb', 'notebook'],
    ['report.md', 'markdown'],
    ['notes.txt', 'text'],
    ['fix.patch', 'text'],
    ['short.html', 'text'],
    ['dir.d/notes', 'other'],
    ['LICENSE', 'other'],
    ['data.bin', 'other'],
  ]) assert.equal(Viewer.kindOf(name), expected, name);
});

test('the lines of a text are those it has, the empty ones too, without one for its final newline', () => {
  assert.deepEqual(linesOf('first\nsecond\n\nfourth\n'), ['first', 'second', '', 'fourth']);
  assert.deepEqual(linesOf('no newline at the end'), ['no newline at the end']);
  assert.deepEqual(linesOf('ends with an empty line\n\n'), ['ends with an empty line', '']);
});

test('an address on the web or in the page is followed as it is, a path is asked of the application, and an address for a program is not followed', () => {
  const asked = [];
  const links = {
    resolveLink(path, type) {
      asked.push([path, type]);
      return path.startsWith('nowhere') ? undefined : `/${type}/${path}`;
    },
  };
  for (const [destination, type, expected] of [
    ['https://example.com/', 'link', 'https://example.com/'],
    ['HTTP://example.com/', 'link', 'HTTP://example.com/'],
    ['mailto:someone@example.com', 'link', 'mailto:someone@example.com'],
    ['//example.com/figure.png', 'image', '//example.com/figure.png'],
    ['data:image/png;base64,aGk=', 'image', 'data:image/png;base64,aGk='],
    ['#report', 'link', '#report'],
    ['../figs/plot.png', 'image', '/image/../figs/plot.png'],
    ['more.md#top', 'link', '/link/more.md#top'],
    ['nowhere.md', 'link', undefined],
    ['vscode://open', 'link', undefined],
    ['javascript:alert(1)', 'link', undefined],
  ]) assert.equal(resolved(links, destination, type), expected, destination);
  // Only a path is asked of the application.
  assert.deepEqual(asked, [['../figs/plot.png', 'image'], ['more.md#top', 'link'], ['nowhere.md', 'link']]);
});

test('a block of Markdown is the source lines it was written on, without the empty lines after it, and a fenced block is its code without the fences', () => {
  const source = '# Report\n\nA paragraph\nover two lines.\n\n\n- one\n- two\n  more\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```py\ncode\n```\n\n```\nnever closed\n';
  const lines = source.split('\n');
  const found = {};
  for (const token of markdownit().parse(source, {})) {
    if (token.map && (token.level === 0 || token.type === 'list_item_open')) (found[token.type] ??= []).push(sourceLines(lines, token));
  }
  assert.deepEqual(found, {
    heading_open: [[1, 1]],
    paragraph_open: [[3, 4]],
    bullet_list_open: [[7, 9]],
    list_item_open: [[7, 7], [8, 9]],
    table_open: [[11, 13]],
    fence: [[16, 16], [20, 20]],
  });
});

test('what a cell printed is read as a terminal would show it: without the escapes that colour it, and a line written over is the last that was written', () => {
  assert.equal(terminalText('loading <1>\n  5%\r 50%\r100%\n'), 'loading <1>\n100%');
  assert.equal(terminalText('\u001b[31mValueError\u001b[0m: bad'), 'ValueError: bad');
  assert.equal(terminalText('one\r\ntwo\n'), 'one\ntwo');
});
