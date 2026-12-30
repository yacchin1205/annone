import { comments } from './comments.js';
import { element } from './element.js';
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
    const tools = element('span', { class: 'tools' });
    const status = element('span', { class: 'status', role: 'status' });
    const content = element('article', { class: `content ${file.kind}`, 'aria-label': file.name });
    const list = element('ol', { class: 'list' });
    const root = element('div', { class: 'annone' },
      element('header', {}, element('span', { class: 'path' }, file.name), tools, status),
      element('div', { class: 'panes' }, content, element('aside', { class: 'comments', 'aria-label': 'Comments' }, element('h2', {}, 'Comments'), list)));
    viewer.#root = root;
    viewer.#tools = tools;
    viewer.#comments = comments({
      root,
      list,
      status,
      file,
      renderer,
      tell: (signal, data) => {
        for (const listener of viewer.#listeners) listener[signal](data);
      },
    }, given, permission);
    // A renderer measures what it draws, so the file is put on the page
    // in its place; a file that cannot be shown leaves nothing there.
    place.append(root);
    try {
      viewer.#comments.start(await renderer.render({
        root,
        content,
        tools,
        file,
        links,
        text,
        pdfjs: Viewer.pdfjs,
        cleanup: (undo) => viewer.#cleanups.push(undo),
        ...viewer.#comments.pointing,
      }));
    } catch (err) {
      viewer.destroy();
      throw err;
    }
    return viewer;
  }

  #root;
  #tools;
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
    this.#tools.append(tool);
  }

  on(listener) {
    this.#listeners.push(listener);
  }

  destroy() {
    for (const undo of this.#cleanups) undo();
    this.#root.remove();
  }
}
