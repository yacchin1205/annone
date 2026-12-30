const IMAGE = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml'], ['.bmp', 'image/bmp'], ['.avif', 'image/avif']]);
const VIDEO = new Map([['.mp4', 'video/mp4'], ['.m4v', 'video/mp4'], ['.webm', 'video/webm'], ['.mov', 'video/quicktime']]);
const AUDIO = new Map([['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.m4a', 'audio/mp4'], ['.aac', 'audio/aac'], ['.ogg', 'audio/ogg'], ['.oga', 'audio/ogg'], ['.opus', 'audio/ogg'], ['.flac', 'audio/flac']]);

export function mediaElement(name) {
  if (VIDEO.has(ext(name))) return 'video';
  if (AUDIO.has(ext(name))) return 'audio';
  return '';
}

// The media type of an image, a video or a sound, by the file's name.
export function mediaType(name) {
  const e = ext(name);
  return IMAGE.get(e) ?? VIDEO.get(e) ?? AUDIO.get(e);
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
