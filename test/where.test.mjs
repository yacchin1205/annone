// What a comment's place is called, for every kind of place the model
// names: by the human who sees the page, and by a reader who has only text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shown, said as told } from '../viewer/where.js';
import { said } from '../viewer/said.js';

const places = JSON.parse(readFileSync(new URL('anchors.json', import.meta.url)));

for (const place of places) {
  test(`in ${place.in}, ${JSON.stringify(place.anchor)} is "${place.shown}" to the human and "${place.said}" to a reader`, () => {
    assert.equal(shown(place.anchor), place.shown);
    assert.equal(told(place.anchor), place.said);
  });
}

test('a review is told as the file, then each comment by its place, the text quoted there and what the human wrote', () => {
  const comments = [
    { id: '1', at: '2026-12-30T00:00:00Z', anchor: { lines: [2, 3], quote: 'two' }, body: 'these two\nand why' },
    { id: '2', at: '2026-12-30T00:00:01Z', anchor: { point: [0.25, 0.5] }, body: 'here' },
  ];
  assert.equal(said('notes.txt', comments), 'notes.txt\n  L2-3  "two"\n    these two\n    and why\n  (25%, 50%)\n    here');
  assert.equal(said('notes.txt', []), 'notes.txt');
});
