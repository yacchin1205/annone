import { Viewer } from 'annone';

export const DOWNLOAD = 'application/octet-stream';

// A file is not served under a type that would have a browser that opens
// the address by itself run the file or follow it. So a PDF or an SVG,
// which a browser shows with its links, is a download, as is whatever is
// under a type not named here.
const shownOnly = (type) => type === 'text/plain; charset=utf-8'
  || (type.startsWith('image/') && type !== 'image/svg+xml')
  || type.startsWith('video/')
  || type.startsWith('audio/');

export function servedAs(name, kind) {
  const type = Viewer.mediaTypeOf(kind, name);
  if (type === undefined) throw new Error(`annone has no type to serve ${name} under`);
  return shownOnly(type) ? type : DOWNLOAD;
}
