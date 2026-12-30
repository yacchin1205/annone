// A file is given by its kind and by ways to get its content, not by its
// bytes: a video may be too large to hold.
import { classify, HEAD } from './classify.js';

export function held(name, bytes, url) {
  return {
    name,
    kind: classify(name, bytes.length, bytes.subarray(0, HEAD)),
    text: async () => new TextDecoder().decode(bytes),
    url,
    pdf: () => ({ data: bytes.slice() }),
  };
}
