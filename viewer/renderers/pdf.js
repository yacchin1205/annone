import { element } from '../element.js';
import { extension } from '../extension.js';
import { elementToCanvas, sheetToCanvas } from '../picture.js';
import { mark, pointable, scalable, where as whereOn } from './image.js';

export const shows = (name) => extension(name) === '.pdf';

export const hint = () => 'Click a spot of a page, or drag over an area, to comment on it.';

export const describeAnchor = () => 'In a PDF it is `page`, counted from 1, with `point: [x, y]` or `rect: [x, y, width, height]`, in fractions of the page from its left and its top, and with a rect `quote`, the text under it where there is some.';

export const mediaType = () => 'application/pdf';

export const where = (anchor) => `page ${anchor.page}, ${whereOn(anchor)}` + (anchor.quote === undefined ? '' : `: “${anchor.quote}”`);

export function render(view) {
  const { content, say } = view;
  const base = view.pdfjs;
  if (base === undefined) throw new Error('Viewer.pdfjs does not say where PDF.js is served');
  const holder = element('div', { class: 'pdf' }, element('p', { class: 'other' }, 'Drawing the PDF…'));
  content.append(holder);
  // A page is the place of its drawing, which marks are put on.
  const pages = [];
  const drawings = [];
  (async () => {
    const pdfjs = await import(base + 'build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'build/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({
      url: view.file.url,
      cMapUrl: base + 'cmaps/',
      standardFontDataUrl: base + 'standard_fonts/',
      wasmUrl: base + 'wasm/',
      isEvalSupported: false,
      enableXfa: false,
    }).promise;
    holder.textContent = '';
    const width = Math.min(holder.clientWidth || 800, 1000);
    // Every page has its place at its size from the start, so that a
    // comment's mark has where to go and the scroll does not jump; a
    // page is drawn when it comes near the screen, so that a long PDF
    // opens at once. It is drawn anew at each scale, at the size it has
    // then: a drawing under way is given up, and one that began at
    // another scale leaves the page to the later.
    const turns = new Map();
    const tasks = new Map();
    const draw = async (n) => {
      const canvas = pages[n - 1];
      const drawing = drawings[n - 1];
      const turn = (turns.get(n) || 0) + 1;
      turns.set(n, turn);
      const before = tasks.get(n);
      if (before) {
        before.cancel();
        await before.promise.catch(() => {});
      }
      const page = await doc.getPage(n);
      if (turns.get(n) !== turn) return;
      const unscaled = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: parseFloat(drawing.style.width) / unscaled.width * (window.devicePixelRatio || 1) });
      drawing.width = viewport.width;
      drawing.height = viewport.height;
      const task = page.render({ canvas: drawing, viewport });
      tasks.set(n, task);
      try {
        await task.promise;
      } catch (err) {
        if (turns.get(n) !== turn) return;
        throw err;
      }
      canvas.classList.add('drawn');
    };
    const near = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        near.unobserve(entry.target);
        const n = pages.indexOf(entry.target) + 1;
        draw(n).catch((err) => say('page ' + n + ' could not be drawn: ' + err.message));
      }
    }, { root: content, rootMargin: '100% 0px' });

    const texts = new Map();
    const textOf = async (n) => {
      if (!texts.has(n)) {
        texts.set(n, (async () => {
          const page = await doc.getPage(n);
          const unscaled = page.getViewport({ scale: 1 });
          const content = await page.getTextContent();
          let str = '';
          const pieces = [];
          for (const item of content.items) {
            if (!item.str) continue;
            // The piece's box from its baseline origin, its width and
            // its font's height.
            const [a, b, , , e, f] = pdfjs.Util.transform(unscaled.transform, item.transform);
            const height = Math.hypot(a, b);
            pieces.push({ start: str.length, end: str.length + item.str.length, x: e / unscaled.width, y: (f - height) / unscaled.height, w: item.width / unscaled.width, h: height / unscaled.height });
            str += item.str + (item.hasEOL ? ' ' : '');
          }
          return { str, pieces };
        })());
      }
      return texts.get(n);
    };

    // A page's own size: a point of the PDF is 1/72 inch, and a CSS
    // pixel 1/96.
    const own = [];
    const size = (scale) => {
      pages.forEach((canvas, i) => {
        const drawing = drawings[i];
        const w = scale === null ? width : own[i].width * scale / 100;
        drawing.style.width = w + 'px';
        drawing.style.height = w * own[i].height / own[i].width + 'px';
        canvas.classList.remove('drawn');
        near.unobserve(canvas);
        near.observe(canvas);
      });
    };
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const unscaled = page.getViewport({ scale: 96 / 72 });
      own.push({ width: unscaled.width, height: unscaled.height });
      const drawing = element('canvas');
      const canvas = element('div', { class: 'canvas page' }, drawing);
      holder.append(canvas);
      pages.push(canvas);
      drawings.push(drawing);
      pointable(view, canvas, drawing, async (pointed) => {
        if ('point' in pointed) return { page: n, ...pointed };
        const quote = quoteOf(await textOf(n), pointed.rect);
        return quote ? { page: n, ...pointed, quote } : { page: n, ...pointed };
      });
    }
    size(null);
    toolbar(view, doc.numPages, pages, textOf);
    const at = () => showing(content, pages) - 1;
    scalable(view, {
      what: 'page',
      steps: [25, 50, 75, 100, 125, 150, 200, 300, 400],
      shown: () => pages[at()].getBoundingClientRect().width / own[at()].width * 100,
      part: () => pages[at()],
      size,
    });
    view.redraw();
  })().catch((err) => {
    say('the PDF could not be drawn: ' + err.message);
  });

  // The pages are there once the PDF is read; a comment on one not there
  // has nothing to be marked on.
  const pageOf = (anchor) => pages[anchor.page - 1] ?? null;
  return {
    mark(anchor, resolved) {
      const canvas = pageOf(anchor);
      return canvas ? mark(canvas, anchor, resolved) : () => {};
    },
    reveal: pageOf,
    // The page the human is at; until the PDF is read there is none.
    toCanvas: () => (pages.length ? elementToCanvas(pages[showing(content, pages) - 1].querySelector('canvas')) : sheetToCanvas(content, [])),
  };
}

function quoteOf(text, [x, y, w, h]) {
  const inside = text.pieces.filter((p) => {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    return cx >= x && cx <= x + w && cy >= y && cy <= y + h;
  });
  return inside.map((p) => text.str.slice(p.start, p.end) + (text.str[p.end] === ' ' ? ' ' : '')).join('').replace(/\s+/g, ' ').trim().slice(0, 200);
}

// The browser's own search cannot see into a drawing: so the toolbar has
// one, through the text of every page.
function toolbar(view, count, pages, textOf) {
  const { content } = view;
  let current = 1;
  const to = (title, label, page) => {
    const button = element('button', { type: 'button', title }, label);
    button.addEventListener('click', () => go(page()));
    return button;
  };
  const pageNo = element('input', { class: 'page-no', type: 'number', min: '1', max: String(count), 'aria-label': 'Page', title: 'Page' });
  const find = element('input', { class: 'find', type: 'search', placeholder: 'Find in the PDF', 'aria-label': 'Find in the PDF', title: 'Enter for the next match, Shift+Enter for the previous' });
  const before = element('button', { type: 'button', class: 'find-prev', title: 'Previous match' }, '↑');
  const after = element('button', { type: 'button', class: 'find-next', title: 'Next match' }, '↓');
  const found = element('span', { class: 'find-count' });
  view.tools.prepend(element('span', { class: 'pdf-bar' },
    to('First page', '«', () => 1), to('Previous page', '‹', () => current - 1),
    pageNo, ' / ', element('span', { class: 'page-count' }, String(count)),
    to('Next page', '›', () => current + 1), to('Last page', '»', () => count),
    find, before, after, found));

  const update = () => {
    current = showing(content, pages);
    if (document.activeElement !== pageNo) pageNo.value = current;
  };
  content.addEventListener('scroll', update, { passive: true });
  update();
  const go = (n) => {
    n = Math.min(count, Math.max(1, n));
    pages[n - 1].scrollIntoView({ block: 'start' });
    pageNo.value = n;
    update();
  };
  pageNo.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const n = parseInt(pageNo.value, 10);
    if (Number.isFinite(n)) go(n);
    pageNo.blur();
  });
  pageNo.addEventListener('blur', () => { pageNo.value = current; });

  let query = '';
  let hits = [];
  let at = -1;
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const search = async () => {
    query = find.value.trim();
    for (const hit of hits) for (const box of hit.boxes) box.remove();
    hits = [];
    at = -1;
    if (!query) {
      found.textContent = '';
      return;
    }
    const asked = query;
    found.textContent = 'Searching…';
    const pattern = new RegExp(escape(query).replace(/\s+/g, '\\s+'), 'gi');
    for (let n = 1; n <= count; n++) {
      const text = await textOf(n);
      if (asked !== query) return;
      for (const match of text.str.matchAll(pattern)) {
        const start = match.index;
        const end = start + match[0].length;
        const boxes = [];
        for (const p of text.pieces) {
          if (p.end <= start || p.start >= end) continue;
          const length = p.end - p.start;
          const from = (Math.max(start, p.start) - p.start) / length;
          const to = (Math.min(end, p.end) - p.start) / length;
          const box = element('div', { class: 'hit' });
          box.style.left = (p.x + p.w * from) * 100 + '%';
          box.style.top = p.y * 100 + '%';
          box.style.width = p.w * (to - from) * 100 + '%';
          box.style.height = p.h * 100 + '%';
          pages[n - 1].append(box);
          boxes.push(box);
        }
        if (boxes.length) hits.push({ page: n, boxes });
      }
    }
    const next = hits.findIndex((hit) => hit.page >= current);
    move(next < 0 ? 0 : next);
  };
  const move = (i) => {
    if (!hits.length) {
      found.textContent = 'No match';
      return;
    }
    if (at >= 0) for (const box of hits[at].boxes) box.classList.remove('current');
    at = (i + hits.length) % hits.length;
    for (const box of hits[at].boxes) box.classList.add('current');
    hits[at].boxes[0].scrollIntoView({ block: 'center' });
    found.textContent = (at + 1) + ' / ' + hits.length;
    update();
  };
  const step = (by) => {
    if (find.value.trim() !== query) search();
    else move(at + by);
  };
  find.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  });
  after.addEventListener('click', () => step(1));
  before.addEventListener('click', () => step(-1));
  view.root.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'f') {
      event.preventDefault();
      find.focus();
      find.select();
    }
  });
}

// The page the window shows most of, counted from 1.
function showing(content, pages) {
  const { top, bottom } = content.getBoundingClientRect();
  let lo = 0;
  let hi = pages.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (pages[mid].getBoundingClientRect().bottom <= top) lo = mid + 1; else hi = mid;
  }
  let best = lo;
  let most = -1;
  for (let i = lo; i < pages.length; i++) {
    const box = pages[i].getBoundingClientRect();
    if (box.top >= bottom) break;
    const seen = Math.min(box.bottom, bottom) - Math.max(box.top, top);
    if (seen > most) {
      most = seen;
      best = i;
    }
  }
  return best + 1;
}
