// The type a file of each extension is served as. An SVG is not served as
// one: opened by itself it is a document, with links to follow.
const DOWNLOAD = 'application/octet-stream';
const IMAGE = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.svg', DOWNLOAD], ['.bmp', 'image/bmp'], ['.avif', 'image/avif']]);
const VIDEO = new Map([['.mp4', 'video/mp4'], ['.m4v', 'video/mp4'], ['.webm', 'video/webm'], ['.mov', 'video/quicktime']]);
const AUDIO = new Map([['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.m4a', 'audio/mp4'], ['.aac', 'audio/aac'], ['.ogg', 'audio/ogg'], ['.oga', 'audio/ogg'], ['.opus', 'audio/ogg'], ['.flac', 'audio/flac']]);

export function mediaElement(name) {
  if (VIDEO.has(ext(name))) return 'video';
  if (AUDIO.has(ext(name))) return 'audio';
  return '';
}

// servedAs is the type a file is served under: what annone shows it as,
// never what would have a browser that opens the address by itself run it
// or follow it. So a text, whatever it is written in, is plain text, and a
// PDF, which a browser shows with its links, is a download.
export function servedAs(name, kind) {
  const e = ext(name);
  if (kind === 'image') return IMAGE.get(e);
  if (kind === 'media') return VIDEO.get(e) ?? AUDIO.get(e);
  if (kind === 'pdf') return DOWNLOAD;
  return 'text/plain; charset=utf-8';
}

// The type the page gives back to what was served as a download.
export function ownType(name) {
  return ext(name) === '.svg' ? 'image/svg+xml' : null;
}

const TEXT_LIMIT = 8 << 20;
// The largest notebook shown as one: its outputs are not put on the page
// as text, so a notebook with figures may be larger than a text.
const NOTEBOOK_LIMIT = 64 << 20;

function ext(name) {
  const at = name.lastIndexOf('.');
  return at < 0 || name.lastIndexOf('/') > at ? '' : name.slice(at).toLowerCase();
}

export const HEAD = 8192;

export function classify(name, size, head) {
  const e = ext(name);
  if (IMAGE.has(e)) return 'image';
  if (mediaElement(name)) return 'media';
  if (e === '.pdf') return 'pdf';
  if (e === '.ipynb' && size <= NOTEBOOK_LIMIT) return 'notebook';
  if (size > TEXT_LIMIT) return 'other';
  if (e === '.md' || e === '.markdown') return 'markdown';
  return reads(head) ? 'text' : 'other';
}

function reads(head) {
  if (head.includes(0)) return false;
  // A sample cut from a longer file may end inside a character.
  for (let i = 0; i < 4 && head.length === HEAD; i++) {
    if (valid(head)) break;
    head = head.subarray(0, head.length - 1);
  }
  return valid(head);
}

function valid(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch (err) {
    return false;
  }
}
