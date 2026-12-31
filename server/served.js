// How the Server serves a file it keeps: under the type of what it is shown
// as, never one that would have a browser that opens the address by itself
// run the file or follow it. So a text, whatever it is written in, is plain
// text, and a PDF or an SVG, which a browser shows with its links, is a
// download.
export const DOWNLOAD = 'application/octet-stream';

const TYPES = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml'], ['.bmp', 'image/bmp'], ['.avif', 'image/avif'],
  ['.mp4', 'video/mp4'], ['.m4v', 'video/mp4'], ['.webm', 'video/webm'], ['.mov', 'video/quicktime'],
  ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.m4a', 'audio/mp4'], ['.aac', 'audio/aac'], ['.ogg', 'audio/ogg'], ['.oga', 'audio/ogg'], ['.opus', 'audio/ogg'], ['.flac', 'audio/flac'],
]);

export function servedAs(name, kind) {
  if (kind === 'pdf' || kind === 'model') return DOWNLOAD;
  if (kind !== 'image' && kind !== 'media') return 'text/plain; charset=utf-8';
  const type = TYPES.get(name.slice(name.lastIndexOf('.')).toLowerCase());
  if (type === undefined) throw new Error(`annone has no type to serve ${name} under`);
  return type === 'image/svg+xml' ? DOWNLOAD : type;
}
