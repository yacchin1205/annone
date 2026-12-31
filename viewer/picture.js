import { toCanvas } from 'html-to-image';
import { fitted } from './fitting.js';

// The file is pictured as the human sees it: the part of it that is in
// the window, where it is there. What is drawn is a copy of that part
// alone, since a file may be a hundred times as long as what is seen of
// it, and copying all of it to draw a screenful takes as long.

const blank = 'height: 0; min-height: 0; margin: 0; padding: 0; border: 0; overflow: hidden;';

// Where an image is that the picture could not have, a box says so.
const MISSING_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect x=".5" y=".5" width="23" height="23" fill="#eee" stroke="#999"/><path d="M4,4 L20,20 M20,4 L4,20" stroke="#999"/></svg>';
const MISSING = new Blob([MISSING_SVG], { type: 'image/svg+xml' });
const MISSING_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(MISSING_SVG);

export async function picture(content) {
  const box = content.getBoundingClientRect();
  const top = box.top + content.clientTop;
  const bottom = top + content.clientHeight;
  // What is laid out in a line stays with its line; of what is stacked,
  // only what reaches into the window is copied.
  const seen = (el) => {
    const at = el.getBoundingClientRect();
    return (at.bottom > top && at.top < bottom) || getComputedStyle(el).display.startsWith('inline');
  };
  // Where something that was left out stood, a blank of its kind stands,
  // made as high as keeps what follows where it is seen.
  const blanks = [];
  const copy = (original) => {
    let made = original.cloneNode(false);
    if (original instanceof HTMLCanvasElement) {
      made.getContext('2d').drawImage(original, 0, 0);
    } else if (original instanceof HTMLVideoElement) {
      made = Object.assign(document.createElement('canvas'), { width: original.videoWidth, height: original.videoHeight, className: original.className });
      made.style.cssText = `width: ${original.clientWidth}px; height: ${original.clientHeight}px;`;
      made.getContext('2d').drawImage(original, 0, 0);
    }
    let left = original === content;
    for (const child of original.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) made.append(child.cloneNode());
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      if (!seen(child)) {
        left = true;
        continue;
      }
      if (left) {
        const spacer = original === content ? document.createElement('div') : child.cloneNode(false);
        spacer.removeAttribute('id');
        spacer.style.cssText = blank;
        if (child.localName === 'tr') spacer.append(document.createElement('td'));
        made.append(spacer);
        const blankOf = { spacer, original: child };
        blanks.push(blankOf);
        blankOf.kept = copy(child);
        made.append(blankOf.kept);
        left = false;
      } else {
        made.append(copy(child));
      }
    }
    return made;
  };
  const replica = copy(content);
  // It is laid out beside the page, out of sight, to be measured.
  replica.style.cssText = `position: fixed; left: -100000px; top: 0; box-sizing: border-box; flex: none; overflow: hidden; width: ${content.clientWidth}px; height: ${content.clientHeight}px; max-width: none; max-height: none; min-height: 0;`;
  content.after(replica);
  try {
    const origin = replica.getBoundingClientRect().top + replica.clientTop;
    for (const { spacer, original, kept } of blanks) {
      const off = (original.getBoundingClientRect().top - top) - (kept.getBoundingClientRect().top - origin);
      // What the window cuts off at its top stands above it.
      if (off < 0) spacer.style.marginTop = off + 'px';
      else spacer.style.height = off + 'px';
    }
    const images = Array.from(replica.querySelectorAll('img'));
    await Promise.all([
      ...images.map((image) => image.decode().catch(() => {})),
      ...Array.from(replica.querySelectorAll('iframe'), (frame) => new Promise((done) => frame.addEventListener('load', done, { once: true }))),
    ]);
    // Drawing reads again what the copy names. Only the images the page
    // itself shows are read: what a frame holds names what the frame kept
    // from loading, and the picture is not to load it in the frame's stead.
    const shown = new Set(images.map((image) => image.currentSrc));
    return await fitted(await toCanvas(replica, {
      width: content.clientWidth,
      height: content.clientHeight,
      pixelRatio: window.devicePixelRatio,
      backgroundColor: '#fff',
      style: { position: 'static', left: '0' },
      skipFonts: true,
      resources: { resolve: ({ url }) => (shown.has(url) || url.startsWith('data:') ? undefined : MISSING) },
      imagePlaceholder: MISSING_URL,
    }), true);
  } finally {
    replica.remove();
  }
}
