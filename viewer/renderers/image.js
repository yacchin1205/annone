import { element } from '../element.js';
import { extension } from '../extension.js';
import { elementToCanvas } from '../picture.js';

const TYPES = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml'], ['.bmp', 'image/bmp'], ['.avif', 'image/avif']]);

export const shows = (name) => TYPES.has(extension(name));

export const hint = () => 'Click a spot, or drag over an area, to comment on it.';

export const describeAnchor = () => 'In an image it is `point: [x, y]` or `rect: [x, y, width, height]`, in fractions of the picture from its left and its top.';

export const mediaType = (name) => TYPES.get(extension(name));

const percent = (v) => Math.round(v * 100) + '%';

// A spot or an area in words, for an image and for a page of a PDF.
export function where(shape) {
  if ('point' in shape) return `at (${percent(shape.point[0])}, ${percent(shape.point[1])})`;
  const [x, y, w, h] = shape.rect.map(percent);
  return `area at (${x}, ${y}) ${w} × ${h}`;
}

const clamp = (v) => Math.min(1, Math.max(0, v));
const round = (values) => values.map((v) => Math.round(v * 1000) / 1000);

function place(canvas, anchor, className) {
  const el = element('div', { class: className });
  if ('point' in anchor) {
    el.classList.add('point');
    el.style.left = anchor.point[0] * 100 + '%';
    el.style.top = anchor.point[1] * 100 + '%';
  } else {
    el.style.left = anchor.rect[0] * 100 + '%';
    el.style.top = anchor.rect[1] * 100 + '%';
    el.style.width = anchor.rect[2] * 100 + '%';
    el.style.height = anchor.rect[3] * 100 + '%';
  }
  canvas.append(el);
  return () => el.remove();
}

export function mark(canvas, anchor, resolved) {
  return place(canvas, anchor, 'mark' + (resolved ? ' resolved' : ''));
}

// pointable makes a picture take a spot or an area, and anchored makes the
// anchor of one.
export function pointable(view, canvas, picture, anchored) {
  let start = null;
  const fraction = (event) => {
    const box = picture.getBoundingClientRect();
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  };
  canvas.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    start = fraction(event);
    event.preventDefault();
  });
  canvas.addEventListener('mouseup', async (event) => {
    if (!start) return;
    const end = fraction(event);
    const w = Math.abs(end[0] - start[0]);
    const h = Math.abs(end[1] - start[1]);
    const from = start;
    start = null;
    const anchor = await anchored(w < 0.01 && h < 0.01
      ? { point: round(end) }
      : { rect: round([Math.min(from[0], end[0]), Math.min(from[1], end[1]), w, h]) });
    view.point(anchor, () => place(canvas, anchor, 'mark sel'));
  });
}

export function scalable(view, { what, steps, shown, part, size }) {
  const { content, say } = view;
  const fit = element('button', { type: 'button', class: 'zoom-fit' });
  const smaller = element('button', { type: 'button', class: 'zoom-out', title: 'Smaller' }, '−');
  const field = element('input', { class: 'zoom', inputmode: 'numeric', 'aria-label': 'Scale', title: `Scale, in percent of the ${what}'s own size` });
  const larger = element('button', { type: 'button', class: 'zoom-in', title: 'Larger' }, '+');
  view.tools.append(element('span', { class: 'zoom-bar' }, fit, smaller, field, element('span', {}, '%'), larger));
  let scale = null; // percent of the picture's own size, or null when fitted
  const name = () => {
    fit.textContent = scale === null ? 'Actual size' : 'Fit';
    fit.title = scale === null ? 'Show the ' + what + ' at its own size' : 'Fit the ' + what + ' to the width of the window';
    field.value = scale === null ? Math.round(shown()) : scale;
  };
  const middle = () => {
    const box = content.getBoundingClientRect();
    return [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  };
  const set = (next) => {
    const [x, y] = middle();
    const picture = part();
    const before = picture.getBoundingClientRect();
    const at = [clamp((x - before.left) / before.width), clamp((y - before.top) / before.height)];
    scale = next;
    content.classList.toggle('zoomed', scale !== null);
    size(scale);
    name();
    const after = picture.getBoundingClientRect();
    const [nx, ny] = middle();
    const dx = after.left + at[0] * after.width - nx;
    const dy = after.top + at[1] * after.height - ny;
    content.scrollBy(dx, dy);
  };
  fit.addEventListener('click', () => set(scale === null ? 100 : null));
  larger.addEventListener('click', () => {
    const from = scale === null ? Math.round(shown()) : scale;
    set(steps.find((s) => s > from) || steps[steps.length - 1]);
  });
  smaller.addEventListener('click', () => {
    const from = scale === null ? Math.round(shown()) : scale;
    set(steps.slice().reverse().find((s) => s < from) || steps[0]);
  });
  field.addEventListener('change', () => {
    const asked = Number(field.value);
    if (Number.isFinite(asked) && asked >= steps[0] && asked <= steps[steps.length - 1]) {
      say('');
      set(asked);
      return;
    }
    say('The scale is a number from ' + steps[0] + ' to ' + steps[steps.length - 1] + '.');
    name();
  });
  window.addEventListener('resize', name);
  view.cleanup(() => window.removeEventListener('resize', name));
  name();
}

// The file may be served from another origin, to this page alone: so it is
// asked for as such a file is.
export function render(view) {
  const image = element('img', { class: 'image', crossorigin: 'anonymous', src: view.file.url, alt: view.file.name });
  const canvas = element('div', { class: 'canvas' }, image);
  view.content.append(canvas);
  pointable(view, canvas, image, (anchor) => anchor);
  const scaled = () => scalable(view, {
    what: 'image',
    steps: [10, 25, 50, 75, 100, 150, 200, 300, 400, 800, 1600],
    shown: () => image.getBoundingClientRect().width / image.naturalWidth * 100,
    part: () => image,
    size: (scale) => { image.style.width = scale === null ? '' : image.naturalWidth * scale / 100 + 'px'; },
  });
  if (image.complete) scaled();
  else image.addEventListener('load', scaled, { once: true });
  return {
    mark: (anchor, resolved) => mark(canvas, anchor, resolved),
    reveal: () => canvas,
    toCanvas: () => elementToCanvas(image),
  };
}
