import { toCanvas } from 'html-to-image';

// The pictures of a part of the file that a device is handed to write on.
// A kind makes the picture of its own part, with one of these or by
// itself: it is of the file, so what the page shows over the file, a
// comment's mark, what is selected, is not in it.

// What an element draws, an image, a canvas or a video's frame, at the
// size it is shown, on white.
export function elementToCanvas(element) {
  const { width, height } = element.getBoundingClientRect();
  const ratio = window.devicePixelRatio;
  const made = Object.assign(document.createElement('canvas'), { width: Math.round(width * ratio), height: Math.round(height * ratio) });
  const c = made.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, made.width, made.height);
  c.drawImage(element, 0, 0, made.width, made.height);
  return made;
}

// Of a file that runs on, a text or a notebook, a sheet's worth from where
// the window begins: as wide as the file is shown, as high as a sheet of
// paper that wide and no less than the window shows, and no further than
// the file goes. The browser gives no picture of what it lays out, so the
// sheet is laid out again beside the page and drawn from that, without
// the classes the kind marks the file with. What is laid out again is that
// sheet alone, not the file: a file may be a hundred times as long, and
// copying all of it takes as long.
export function sheetToCanvas(content, marks) {
  const at = content.getBoundingClientRect();
  const high = Math.max(content.clientHeight, content.clientWidth * Math.SQRT2);
  return partToCanvas(content, marks, {
    left: at.left + content.clientLeft,
    top: at.top + content.clientTop,
    width: content.clientWidth,
    height: Math.min(high, content.scrollHeight - content.scrollTop),
  });
}

const blank = 'height: 0; min-height: 0; margin: 0; padding: 0; border: 0; overflow: hidden;';

// Where an image is that the picture could not have, a box says so.
const MISSING_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect x=".5" y=".5" width="23" height="23" fill="#eee" stroke="#999"/><path d="M4,4 L20,20 M20,4 L4,20" stroke="#999"/></svg>';
const MISSING = new Blob([MISSING_SVG], { type: 'image/svg+xml' });
const MISSING_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(MISSING_SVG);

async function partToCanvas(content, marks, part) {
  const { top } = part;
  const bottom = top + part.height;
  // What is laid out in a line stays with its line; of what is stacked,
  // only what reaches into the part is copied.
  const seen = (el) => {
    const at = el.getBoundingClientRect();
    return (at.bottom > top && at.top < bottom) || getComputedStyle(el).display.startsWith('inline');
  };
  // Where something that was left out stood, a blank of its kind stands,
  // made as high as keeps what follows where it is seen.
  const blanks = [];
  const copy = (original) => {
    const made = original.cloneNode(false);
    made.classList.remove(...marks);
    // Whether a box is checked is not written in the element, and what
    // draws the picture goes by what is written.
    if (original instanceof HTMLInputElement) made.toggleAttribute('checked', original.checked);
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
  // It is laid out as wide as the file is, beside the page and out of
  // sight, to be measured, behind a frame that cuts the part out of it.
  const across = part.left - (content.getBoundingClientRect().left + content.clientLeft - content.scrollLeft);
  replica.style.cssText = `box-sizing: border-box; flex: none; overflow: visible; width: ${content.clientWidth}px; height: auto; max-width: none; max-height: none; min-height: 0; margin-left: ${-across}px;`;
  const frame = document.createElement('div');
  frame.style.cssText = `position: fixed; left: -100000px; top: 0; overflow: hidden; width: ${part.width}px; height: ${part.height}px;`;
  frame.append(replica);
  content.after(frame);
  try {
    const origin = replica.getBoundingClientRect().top + replica.clientTop;
    for (const { spacer, original, kept } of blanks) {
      const off = (original.getBoundingClientRect().top - top) - (kept.getBoundingClientRect().top - origin);
      // What the part cuts off at its top stands above it.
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
    return await toCanvas(frame, {
      width: part.width,
      height: part.height,
      pixelRatio: window.devicePixelRatio,
      backgroundColor: '#fff',
      style: { position: 'static', left: '0' },
      skipFonts: true,
      resources: { resolve: ({ url }) => (shown.has(url) || url.startsWith('data:') ? undefined : MISSING) },
      imagePlaceholder: MISSING_URL,
    });
  } finally {
    frame.remove();
  }
}
