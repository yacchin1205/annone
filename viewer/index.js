import { start } from './comments.js';
import { escapeHTML } from './html.js';
import { renderers } from './renderers/index.js';

export { classify, HEAD, mediaType } from './classify.js';
export { held } from './file.js';
export { memory } from './memory.js';
export { places } from './renderers/index.js';
export { said } from './said.js';

// A path a Markdown file names has an address only where the host knows
// the file's neighbours; an address on the web and a place in the page
// itself need none. An address of another scheme is one for a program of
// the human's machine to open, and is not passed on.
function own(destination) {
  return /^(https?:|mailto:|data:|\/\/|#)/i.test(destination) ? destination : null;
}

export async function mount({ file, host, resolve = own }) {
  const { kind } = file;
  const renderer = renderers[kind];
  const content = await renderer.page({ name: file.name, text: file.text, url: file.url, crossOrigin: file.crossOrigin, resolve });
  document.title = file.name.slice(file.name.lastIndexOf('/') + 1);
  document.body.dataset.kind = kind;
  document.body.innerHTML = `<header><span class="path">${escapeHTML(file.name)}</span><span id="status"></span></header>
<main><article id="content" class="${kind}">
${content}</article><aside id="comments"><h2>Comments</h2><ol id="list"></ol></aside></main>`;
  const comments = await start({
    renderer,
    host: { reviews: host.reviews, resolve: host.resolve, copy: host.copy, text: file.text, pdf: file.pdf, pdfjs: host.pdfjs },
  });
  return { kind, ...comments };
}
