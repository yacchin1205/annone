// Files the tests show.
import { readFileSync } from 'node:fs';

// A video of two seconds, 160 by 90, made once with
//   ffmpeg -f lavfi -i testsrc=duration=2:size=160x90:rate=10 -c:v libvpx -b:v 40k -an clip.webm
export function webm() {
  return readFileSync(new URL('clip.webm', import.meta.url));
}

// A sound of silence, a second long.
export function wav() {
  const rate = 8000;
  const out = Buffer.alloc(44 + rate, 128);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + rate, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate, 28);
  out.writeUInt16LE(1, 32);
  out.writeUInt16LE(8, 34);
  out.write('data', 36);
  out.writeUInt32LE(rate, 40);
  return out;
}

// A PDF of one page that says a line of text.
export function pdf(text) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 18 Tf 40 120 Td (${text}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return out + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

// A model whose sides differ, so that a side shown as another is told: a
// slab 40 by 20 by 10 on the plane of x and y, with a block 10 by 10 by 15
// standing on it at the corner of least x and y. Seen from the front, which
// looks along y, the block is at the left; seen from the right, which looks
// against x, it is at the left too, the front of the model being there.
export function bracket() {
  const box = ([x0, y0, z0], [x1, y1, z1]) => {
    const p = (x, y, z) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
    const face = (n, a, b, c, d) => [[n, a, b, c], [n, a, c, d]];
    return [
      ...face([0, 0, -1], p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)), ...face([0, 0, 1], p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)),
      ...face([0, -1, 0], p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)), ...face([0, 1, 0], p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)),
      ...face([-1, 0, 0], p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)), ...face([1, 0, 0], p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)),
    ];
  };
  const faces = [...box([0, 0, 0], [40, 20, 10]), ...box([0, 0, 10], [10, 10, 25])];
  const file = Buffer.alloc(84 + faces.length * 50);
  file.writeUInt32LE(faces.length, 80);
  faces.forEach((corners, i) => corners.flat().forEach((value, j) => file.writeFloatLE(value, 84 + i * 50 + j * 4)));
  return file;
}
