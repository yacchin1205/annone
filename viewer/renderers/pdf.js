import { extension } from '../extension.js';
import { mark, pointable, scalable, where as whereOn } from './image.js';

export const shows = (name) => extension(name) === '.pdf';

export const hint = () => 'Click a spot of a page, or drag over an area, to comment on it.';

export const where = (anchor) => `page ${anchor.page}, ${whereOn(anchor)}` + (anchor.quote === undefined ? '' : `: “${anchor.quote}”`);

export function page() {
  return '<div class="pdf"><p class="other">Drawing the PDF…</p></div>';
}

export function start(view) {
  const { content, say } = view;
  const holder = content.querySelector('.pdf');
  const base = view.pdfjs;
  if (base === undefined) throw new Error('Viewer.pdfjs does not say where PDF.js is served');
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
    const draw = async (n, canvas) => {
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
      const drawing = canvas.querySelector('canvas');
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
        const n = Number(entry.target.dataset.page);
        draw(n, entry.target).catch((err) => say('page ' + n + ' could not be drawn: ' + err.message));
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

    const pages = [];
    // A page's own size: a point of the PDF is 1/72 inch, and a CSS
    // pixel 1/96.
    const own = [];
    const size = (scale) => {
      pages.forEach((canvas, i) => {
        const drawing = canvas.querySelector('canvas');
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
      const canvas = document.createElement('div');
      canvas.className = 'canvas page';
      canvas.dataset.page = n;
      const drawing = document.createElement('canvas');
      canvas.append(drawing);
      holder.append(canvas);
      pages.push(canvas);
      pointable(view, canvas, drawing, async (pointed) => {
        if ('point' in pointed) return { page: n, ...pointed };
        const quote = quoteOf(await textOf(n), pointed.rect);
        return quote ? { page: n, ...pointed, quote } : { page: n, ...pointed };
      });
    }
    size(null);
    const showing = toolbar(view, doc.numPages, pages, textOf);
    scalable(view, {
      what: 'page',
      steps: [25, 50, 75, 100, 125, 150, 200, 300, 400],
      shown: () => pages[showing() - 1].getBoundingClientRect().width / own[showing() - 1].width * 100,
      part: () => pages[showing() - 1],
      size,
    });
    view.redraw();
  })().catch((err) => {
    say('the PDF could not be drawn: ' + err.message);
  });

  // The pages are there once the PDF is read; a comment on one not there
  // has nothing to be marked on.
  const pageOf = (anchor) => content.querySelector(`.canvas[data-page="${anchor.page}"]`);
  return {
    mark(anchor, resolved) {
      const canvas = pageOf(anchor);
      if (canvas) mark(canvas, anchor, resolved);
    },
    reveal: pageOf,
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
  const bar = document.createElement('span');
  bar.className = 'pdf-bar';
  bar.innerHTML = '<button type="button" data-go="first" title="First page">«</button><button type="button" data-go="prev" title="Previous page">‹</button>' +
    '<input class="page-no" type="number" min="1" aria-label="Page" title="Page"> / <span class="page-count"></span>' +
    '<button type="button" data-go="next" title="Next page">›</button><button type="button" data-go="last" title="Last page">»</button>' +
    '<input class="find" type="search" placeholder="Find in the PDF" aria-label="Find in the PDF" title="Enter for the next match, Shift+Enter for the previous">' +
    '<button type="button" class="find-prev" title="Previous match">↑</button><button type="button" class="find-next" title="Next match">↓</button><span class="find-count"></span>';
  view.tools.prepend(bar);
  const pageNo = bar.querySelector('.page-no');
  pageNo.max = count;
  bar.querySelector('.page-count').textContent = count;

  let current = 1;
  const showing = () => {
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
  };
  const update = () => {
    current = showing();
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
  bar.addEventListener('click', (event) => {
    const to = event.target.dataset && event.target.dataset.go;
    if (!to) return;
    go({ first: 1, prev: current - 1, next: current + 1, last: count }[to]);
  });
  pageNo.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const n = parseInt(pageNo.value, 10);
    if (Number.isFinite(n)) go(n);
    pageNo.blur();
  });
  pageNo.addEventListener('blur', () => { pageNo.value = current; });

  const find = bar.querySelector('.find');
  const found = bar.querySelector('.find-count');
  let query = '';
  let hits = [];
  let at = -1;
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const search = async () => {
    query = find.value.trim();
    for (const hit of content.querySelectorAll('.canvas .hit')) hit.remove();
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
          const box = document.createElement('div');
          box.className = 'hit';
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
  bar.querySelector('.find-next').addEventListener('click', () => step(1));
  bar.querySelector('.find-prev').addEventListener('click', () => step(-1));
  view.root.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'f') {
      event.preventDefault();
      find.focus();
      find.select();
    }
  });
  return showing;
}
