// How the Server serves a file it keeps: under the type of what the Viewer
// shows it as, never one that would have a browser that opens the address
// by itself run the file or follow it. So a text, whatever it is written
// in, is plain text, and a PDF or an SVG, which a browser shows with its
// links, is a download.
import { mediaType } from '../viewer/index.js';

export const DOWNLOAD = 'application/octet-stream';

export function servedAs(name, kind) {
  if (kind === 'pdf') return DOWNLOAD;
  if (kind !== 'image' && kind !== 'media') return 'text/plain; charset=utf-8';
  const type = mediaType(name);
  return type === 'image/svg+xml' ? DOWNLOAD : type;
}
