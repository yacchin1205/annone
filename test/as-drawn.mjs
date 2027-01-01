import assert from 'node:assert/strict';

// A part of the file as its kind draws it: the page as the browser shows
// it, in so far as the part is in the window, while the page shows nothing
// over the file, no comment's mark and nothing selected. It is taken
// before the human hands the part to their device, since the page may be
// laid out anew once they have.
export async function drawnNow(page, part, room) {
  const [whole, within] = [await part.boundingBox(), await room.boundingBox()];
  const view = page.viewportSize();
  const left = Math.max(whole.x, within.x, 0);
  const top = Math.max(whole.y, within.y, 0);
  // The room's scroll bar is at its right and is not of the file.
  const right = Math.min(whole.x + whole.width, within.x + within.width - 16, view.width);
  const bottom = Math.min(whole.y + whole.height, within.y + within.height, view.height);
  const clip = { x: Math.ceil(left), y: Math.ceil(top), width: Math.floor(right - left) - 1, height: Math.floor(bottom - top) - 1 };
  return { seen: await page.screenshot({ clip }), dx: clip.x - whole.x, dy: clip.y - whole.y, width: clip.width, height: clip.height };
}

// The picture a device is handed is of the part of the file as its kind
// draws it: held beside that, it is the same. The two are compared square by square, eight pixels
// a side, and no square differs: a box that is checked, a name beside a
// drawing, a figure are each several squares. A square of the picture is
// held against the page there and a pixel to each side, since the picture
// is drawn from where its part begins, which is not always at a whole
// pixel of the page.
export async function sameAsDrawn(page, picture, { seen, dx, dy, width, height }) {
  const worst = await page.evaluate(async ([handed, type, shown, dx, dy, width, height]) => {
    const pixels = async (bytes, mime, sx, sy) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }));
      const canvas = new OffscreenCanvas(width, height);
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(bitmap, sx, sy, width, height, 0, 0, width, height);
      return c.getImageData(0, 0, width, height).data;
    };
    // The mean colour of each square, for the picture also a pixel aside.
    const squares = (data, ox, oy) => {
      const means = [];
      for (let y = 8; y + 16 <= height; y += 8) {
        for (let x = 8; x + 16 <= width; x += 8) {
          const sum = [0, 0, 0];
          for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) for (let ch = 0; ch < 3; ch++) sum[ch] += data[((y + oy + j) * width + x + ox + i) * 4 + ch];
          means.push(sum.map((s) => s / 64));
        }
      }
      return means;
    };
    const page = squares(await pixels(shown, 'image/png', 0, 0), 0, 0);
    const picture = await pixels(handed, type, dx, dy);
    const aside = [-1, 0, 1].flatMap((ox) => [-1, 0, 1].map((oy) => squares(picture, ox, oy)));
    const differing = page.map((mean, i) => Math.min(...aside.map((shifted) => Math.max(...mean.map((value, ch) => Math.abs(value - shifted[i][ch]))))));
    return { squares: differing.filter((d) => d > 16).length, by: Math.round(Math.max(...differing)) };
  }, [Array.from(new Uint8Array(await picture.arrayBuffer())), picture.type, Array.from(seen), dx, dy, width, height]);
  assert.equal(worst.squares, 0, `${worst.squares} squares of the picture differ from the file as it is drawn, by up to ${worst.by} of 255`);
}
