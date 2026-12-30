// A file is given by its kind and by ways to get its content, not by its
// bytes: a video may be too large to hold.
import { classify, HEAD, ownType } from './classify.js';

export function held(name, bytes, url) {
  return {
    name,
    kind: classify(name, bytes.length, bytes.subarray(0, HEAD)),
    text: async () => new TextDecoder().decode(bytes),
    url,
    pdf: () => ({ data: bytes.slice() }),
  };
}

// at is a file kept at an address, of the kind its keeper took it for.
export async function at(name, kind, url) {
  if (!(await fetch(url, { headers: { range: 'bytes=0-0' } })).ok) throw new Error('the file is not kept');
  const type = ownType(name);
  return {
    name,
    kind,
    text: async () => (await fetch(url)).text(),
    url: type === null ? url : URL.createObjectURL(new Blob([await (await fetch(url)).arrayBuffer()], { type })),
    pdf: () => ({ url }),
  };
}
