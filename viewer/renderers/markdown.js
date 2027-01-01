import markdownit from 'markdown-it';
import { element } from '../element.js';
import { extension } from '../extension.js';
import { sheetToCanvas } from '../picture.js';
import { copier, copyFile, lined, linesOf, MARKS, selecting, where } from './text.js';

export { where };

export const shows = (name) => ['.md', '.markdown'].includes(extension(name));
export const hint = () => 'Click a paragraph, heading or list item to comment on it, or a line number in the source.';

export const describeAnchor = () => 'In a Markdown file it is `lines: [first, last]` of its source, counted from 1.';

export const mediaType = () => 'text/plain; charset=utf-8';

// An address on the web and a place in the page itself are followed as
// they are. A path is the name of another file, which only the application
// knows where to read. An address of any other scheme is one for a program
// of the human's machine to open, and is not followed.
export function resolved(links, destination, type) {
  if (/^(https?:|mailto:|data:|\/\/|#)/i.test(destination)) return destination;
  if (/^[a-z][a-z0-9+.-]*:/i.test(destination)) return undefined;
  return links.resolveLink(destination, type);
}

// Raw HTML is parsed, so that a block of it is one block as in any
// Markdown, and then left out: nothing below makes an element of it.
const md = markdownit({ html: true, linkify: true });
md.core.ruler.push('annone_tasks', (state) => {
  state.tokens.forEach((token, i) => {
    if (token.type !== 'list_item_open') return;
    const inline = state.tokens[i + 2];
    const text = inline && inline.type === 'inline' && state.tokens[i + 1].type === 'paragraph_open' ? inline.children[0] : null;
    const box = text && text.type === 'text' ? /^\[([ xX])\] /.exec(text.content) : null;
    if (!box) return;
    text.content = text.content.slice(box[0].length);
    const task = new state.Token('annone_task', '', 0);
    task.meta = { checked: box[1] !== ' ' };
    inline.children.unshift(task);
  });
});

// The source lines of a block, counted from 1. The parser's end is the
// line after the block, and may take the empty lines that follow it; a
// fenced block is its code, and the fences are not lines of it.
export function sourceLines(source, token) {
  let from = token.map[0] + 1;
  let to = token.map[1];
  while (to > from && source[to - 1].trim() === '') to--;
  if (token.type === 'fence' && to > from) {
    const closed = source[to - 1].trim().startsWith(token.markup);
    if (to - (closed ? 1 : 0) > from) {
      from += 1;
      if (closed) to -= 1;
    }
  }
  return [from, to];
}

function attachmentName(destination) {
  return destination.startsWith('attachment:') ? destination.slice('attachment:'.length) : '';
}

const plain = (tokens) => tokens.map((token) => (token.type === 'image' ? plain(token.children) : token.type === 'softbreak' ? '\n' : token.content)).join('');

function open(token) {
  const made = document.createElement(token.tag === 's' ? 'del' : token.tag);
  for (const [name, value] of token.attrs ?? []) {
    // A table's column says how its cells are aligned.
    if (name === 'style') made.style.textAlign = /^text-align:(\w+)$/.exec(value)[1];
    else made.setAttribute(name, value);
  }
  return made;
}

function inline(tokens, parent, { links, attachments }) {
  const into = [parent];
  for (const token of tokens) {
    const top = into[into.length - 1];
    if (token.nesting === -1) {
      into.pop();
      continue;
    }
    if (token.nesting === 1) {
      const made = open(token);
      if (token.type === 'link_open') {
        const href = token.attrGet('href') || '';
        const to = resolved(links, href, 'link');
        if (to === undefined) made.removeAttribute('href');
        else made.setAttribute('href', to);
        // A link opens beside the page, which keeps the place read and a
        // comment being written.
        if (!href.startsWith('#')) {
          made.setAttribute('target', '_blank');
          made.setAttribute('rel', 'noopener');
        }
      }
      top.append(made);
      into.push(made);
      continue;
    }
    switch (token.type) {
      case 'text': top.append(token.content); break;
      case 'softbreak': top.append('\n'); break;
      case 'hardbreak': top.append(element('br')); break;
      case 'code_inline': top.append(element('code', {}, token.content)); break;
      case 'html_inline': break;
      case 'annone_task': {
        const box = element('input', { type: 'checkbox', disabled: '' });
        box.checked = token.meta.checked;
        top.append(box, ' ');
        break;
      }
      case 'image': {
        const src = token.attrGet('src') || '';
        const name = attachmentName(src);
        const to = name && attachments ? attachments(name) : resolved(links, src, 'image');
        const image = element('img', { alt: plain(token.children) });
        if (to !== undefined) image.setAttribute('src', to);
        const title = token.attrGet('title');
        if (title) image.setAttribute('title', title);
        top.append(image);
        break;
      }
      default: throw new Error(`Markdown has ${token.type}, which is not shown`);
    }
  }
}

// markdown puts a Markdown text on the page as what it says, and lets the
// human point at its blocks and list items, each of which is lines of the
// source; anchored makes the anchor of a range of those lines. attachments
// gives the address of an image a notebook's cell holds, by its name.
export function markdown(view, source, anchored, attachments) {
  const lines = linesOf(source);
  const copy = copier(view);
  const context = { links: view.links, attachments };
  const root = element('div', { class: 'md' });
  // What can be pointed at: the blocks, and in them the items of lists.
  const pieces = [];
  const pieceOf = new WeakMap();
  const piece = (made, token, among) => {
    const [from, to] = sourceLines(lines, token);
    const it = { element: made, from, to, inside: [] };
    made.classList.add('pointable');
    pieceOf.set(made, it);
    among.push(it);
    return it;
  };
  const code = (text, attributes = {}) => {
    const button = element('button', { type: 'button', class: 'copy copy-block' }, 'Copy');
    button.addEventListener('click', () => copy(text, button));
    return element('pre', {}, element('code', attributes, text), button);
  };

  const tokens = md.parse(source, {});
  for (let i = 0; i < tokens.length;) {
    let end = i + 1;
    if (tokens[i].nesting === 1) {
      for (let depth = 1; depth > 0; end++) depth += tokens[end].nesting;
    }
    let holder = root;
    let among = pieces;
    if (tokens[i].map) {
      holder = element('div', { class: 'block' });
      root.append(holder);
      among = piece(holder, tokens[i], pieces).inside;
    }
    const into = [holder];
    const items = [among];
    for (const token of tokens.slice(i, end)) {
      const top = into[into.length - 1];
      if (token.type === 'inline') {
        inline(token.children, top, context);
      } else if (token.nesting === 1) {
        // A paragraph of a tight list is not one on the page.
        const made = token.hidden ? top : open(token);
        if (!token.hidden) top.append(made);
        into.push(made);
        const around = items[items.length - 1];
        items.push(token.type === 'list_item_open' && token.map ? piece(made, token, around).inside : around);
      } else if (token.nesting === -1) {
        into.pop();
        items.pop();
      } else if (token.type === 'fence') {
        const language = token.info.trim().split(/\s+/)[0];
        top.append(code(token.content, language ? { class: 'language-' + language } : {}));
      } else if (token.type === 'code_block') {
        top.append(code(token.content));
      } else if (token.type === 'hr') {
        top.append(element('hr'));
      } else if (token.type !== 'html_block') {
        throw new Error(`Markdown has ${token.type}, which is not shown`);
      }
    }
    i = end;
  }

  // The innermost pieces over the lines, not the list or the quote that
  // contains them as well.
  const over = (among, [first, last]) => among.filter((it) => it.from <= last && it.to >= first).flatMap((it) => {
    const inner = over(it.inside, [first, last]);
    return inner.length ? inner : [it];
  });
  const innermost = (among) => among.flatMap((it) => (it.inside.length ? innermost(it.inside) : [it]));

  root.addEventListener('click', (event) => {
    if (selecting(root)) return;
    let it;
    for (let at = event.target; at !== root; at = at.parentNode) {
      if (at.tagName === 'A' || at.tagName === 'BUTTON') return;
      it ??= pieceOf.get(at);
    }
    if (!it) return;
    view.point(anchored([it.from, it.to]), () => {
      it.element.classList.add('sel');
      return () => it.element.classList.remove('sel');
    });
  });

  return {
    element: root,
    // The line of the first piece seen below a height of the window, for
    // the page to be at the same place when it is shown as its source.
    lineBelow(top) {
      const seen = innermost(pieces).find((it) => it.element.getBoundingClientRect().bottom > top);
      return seen ? seen.from : null;
    },
    mark(range) {
      const marked = over(pieces, range).map((it) => it.element);
      for (const made of marked) made.classList.add('has');
      return () => { for (const made of marked) made.classList.remove('has'); };
    },
    reveal: (range) => over(pieces, range)[0]?.element ?? null,
  };
}

export async function render(view) {
  const { content } = view;
  const source = await view.text();
  const anchored = (lines) => ({ lines });
  const page = markdown(view, source, anchored);
  page.element.classList.add('page');
  const text = lined(view, source, anchored);
  const written = element('div', { class: 'source', hidden: '' }, text.element);
  content.append(page.element, written);

  const button = element('button', { type: 'button', class: 'as-source' });
  const name = () => {
    button.textContent = written.hidden ? 'Source' : 'Page';
    button.title = written.hidden ? 'Show the Markdown source' : 'Show the file as a page';
  };
  const lineRead = () => {
    const top = content.getBoundingClientRect().top + 1;
    if (written.hidden) return page.lineBelow(top);
    for (let n = 1; text.row(n); n++) {
      if (text.row(n).getBoundingClientRect().bottom > top) return n;
    }
    return null;
  };
  button.addEventListener('click', () => {
    // An empty line has no block of its own; the next block is its place.
    const line = content.scrollTop > 0 ? lineRead() : null;
    written.hidden = !written.hidden;
    page.element.hidden = !written.hidden;
    name();
    const target = line === null ? null : written.hidden ? page.reveal([line, Infinity]) : text.row(line);
    if (target) content.scrollBy(0, target.getBoundingClientRect().top - content.getBoundingClientRect().top);
    else content.scrollTo(0, 0);
  });
  name();
  view.tools.append(button, copyFile(view));

  return {
    mark(anchor) {
      const marks = [text.mark(anchor.lines), page.mark(anchor.lines)];
      return () => { for (const undo of marks) undo(); };
    },
    // The source is hidden while the page is shown: the block is what is
    // seen then.
    reveal: (anchor) => (written.hidden ? page.reveal(anchor.lines) : text.reveal(anchor.lines)),
    toCanvas: () => sheetToCanvas(view.content, MARKS),
  };
}
