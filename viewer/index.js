import { comments } from './comments.js';
import { element } from './element.js';
import { renderers } from './renderers/index.js';
import { handwriting } from './handwriting.js';

// The Viewer's interface: docs/model/viewer/interface.svg.
export class Viewer {
  static kindOf(name) {
    return Object.keys(renderers).find((kind) => renderers[kind].shows(name)) ?? 'other';
  }

  static describeAnchor(kind) {
    return renderers[kind].describeAnchor();
  }

  static mediaTypeOf(kind, name) {
    return renderers[kind].mediaType(name);
  }

  static async show(place, file, given, permission, links, handwritings) {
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
    const beside = element('aside', { class: 'comments', 'aria-label': 'Comments' }, element('h2', {}, 'Comments'), list);
    const root = element('div', { class: 'annone' },
      element('header', {}, element('span', { class: 'path' }, file.name), tools, status),
      element('div', { class: 'panes' }, content, beside));
    viewer.#root = root;
    viewer.#tools = tools;
    const tell = (signal, data) => {
      for (const listener of viewer.#listeners) listener[signal](data);
    };
    // What a file's renderer gives once the file is shown: where a comment
    // is marked and found, and a picture of the part of the file to write
    // on by hand.
    let shown;
    viewer.#handwriting = handwriting({ file, tools, comments: beside, part: () => shown.toCanvas(), tool: Viewer.reviewTool, tell, say: (message) => { status.textContent = message; } }, handwritings, permission);
    viewer.#comments = comments({
      root,
      list,
      status,
      file,
      renderer,
      tell,
    }, given, permission);
    // A renderer measures what it draws, so the file is put on the page
    // in its place; a file that cannot be shown leaves nothing there.
    place.append(root);
    try {
      shown = await renderer.render({
        root,
        content,
        tools,
        file,
        links,
        text,
        pdfjs: Viewer.pdfjs,
        cleanup: (undo) => viewer.#cleanups.push(undo),
        ...viewer.#comments.pointing,
      });
      viewer.#comments.start(shown);
    } catch (err) {
      viewer.destroy();
      throw err;
    }
    return viewer;
  }

  #root;
  #tools;
  #comments;
  #handwriting;
  #listeners = [];
  #cleanups = [];

  setComments(given) {
    this.#comments.setComments(given);
  }

  setPermission(permission) {
    this.#comments.setPermission(permission);
    this.#handwriting.setPermission(permission);
  }

  setHandwritings(handwritings) {
    this.#handwriting.setHandwritings(handwritings);
  }

  addTool(tool) {
    this.#tools.append(tool);
  }

  on(listener) {
    this.#listeners.push(listener);
  }

  destroy() {
    this.#handwriting.stop();
    for (const undo of this.#cleanups) undo();
    this.#root.remove();
  }
}
