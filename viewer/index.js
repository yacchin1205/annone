import { comments } from './comments.js';
import { escapeHTML } from './html.js';
import { renderers } from './renderers/index.js';

// The Viewer's interface: docs/model/viewer/interface.svg.
export class Viewer {
  static kindOf(name) {
    return Object.keys(renderers).find((kind) => renderers[kind].shows(name)) ?? 'other';
  }

  static async show(place, file, given, permission, links) {
    const viewer = new Viewer();
    const renderer = renderers[file.kind];
    let read;
    const text = () => {
      read ??= fetch(file.url).then((response) => {
        if (!response.ok) throw new Error(`the file could not be read: ${response.status}`);
        return response.text();
      });
      return read;
    };
    const root = document.createElement('div');
    root.className = 'annone';
    root.innerHTML = `<header><span class="path">${escapeHTML(file.name)}</span><span class="tools"></span><span class="status" role="status"></span></header>
<div class="panes"><article class="content ${file.kind}" aria-label="${escapeHTML(file.name)}">
${await renderer.page({ file, text, links })}</article><aside class="comments" aria-label="Comments"><h2>Comments</h2><ol class="list"></ol></aside></div>`;
    place.append(root);
    viewer.#root = root;
    viewer.#comments = comments({
      root,
      file,
      renderer,
      links,
      text,
      pdfjs: Viewer.pdfjs,
      tell: (signal, data) => {
        for (const listener of viewer.#listeners) listener[signal](data);
      },
      cleanup: (undo) => viewer.#cleanups.push(undo),
    }, given, permission);
    return viewer;
  }

  #root;
  #comments;
  #listeners = [];
  #cleanups = [];

  setComments(given) {
    this.#comments.setComments(given);
  }

  setPermission(permission) {
    this.#comments.setPermission(permission);
  }

  addTool(tool) {
    this.#root.querySelector('header .tools').append(tool);
  }

  on(listener) {
    this.#listeners.push(listener);
  }

  destroy() {
    for (const undo of this.#cleanups) undo();
    this.#root.remove();
  }
}
