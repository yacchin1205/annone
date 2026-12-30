import { escapeHTML } from '../html.js';

export const commentOn = 'a spot or an area of an image';
export const hint = 'Click a spot, or drag over an area, to comment on it.';

export function page({ url, crossOrigin }) {
  const asked = crossOrigin === undefined ? '' : ` crossorigin="${escapeHTML(crossOrigin)}"`;
  return `<div class="canvas"><img id="image"${asked} src="${escapeHTML(url)}" alt=""></div>`;
}

const clamp = (v) => Math.min(1, Math.max(0, v));
const round = (values) => values.map((v) => Math.round(v * 1000) / 1000);

export function place(canvas, anchor, className) {
  const el = document.createElement('div');
  el.className = className;
  if (anchor.point) {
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
}

export function mark(canvas, anchor, resolved) {
  place(canvas, anchor, 'mark' + (resolved ? ' resolved' : ''));
}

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
  const header = document.querySelector('header');
  const bar = document.createElement('span');
  bar.id = 'zoom-bar';
  bar.innerHTML = '<button id="zoom-fit"></button><button id="zoom-out" title="Smaller">−</button>' +
    '<input id="zoom" inputmode="numeric" title="Scale, in percent of the ' + what + '\'s own size"><span>%</span>' +
    '<button id="zoom-in" title="Larger">+</button>';
  header.appendChild(bar);
  const fit = bar.querySelector('#zoom-fit');
  const field = bar.querySelector('#zoom');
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
  bar.querySelector('#zoom-in').addEventListener('click', () => {
    const from = scale === null ? Math.round(shown()) : scale;
    set(steps.find((s) => s > from) || steps[steps.length - 1]);
  });
  bar.querySelector('#zoom-out').addEventListener('click', () => {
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
  name();
}

export function start(view) {
  const image = document.getElementById('image');
  const canvas = view.content.querySelector('.canvas');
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
  const pictured = (anchor) => anchor.point !== undefined || anchor.rect !== undefined;
  return {
    mark(anchor, resolved) {
      if (pictured(anchor)) mark(canvas, anchor, resolved);
    },
    reveal: (anchor) => (pictured(anchor) ? canvas : null),
  };
}
