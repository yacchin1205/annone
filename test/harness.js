// The page the tests drive: the viewer with the comments kept in the page.
import { held, memory, mount, said } from '../viewer/index.js';

window.show = async (name, base64, type, kept) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const store = memory({ kept });
  window.comments = () => store.comments();
  window.said = () => said(name, store.comments());
  const options = new URLSearchParams(location.search);
  const viewer = await mount({
    file: held(name, bytes, URL.createObjectURL(new Blob([bytes], { type }))),
    host: { reviews: store.reviews, pdfjs: '/pdfjs/', resolve: options.has('resolve'), copy: options.has('copy') },
  });
  window.freeze = () => viewer.freeze();
  window.writing = () => viewer.writing();
  return viewer.kind;
};
