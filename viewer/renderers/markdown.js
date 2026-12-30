import markdownit from 'markdown-it';
import { extension } from '../extension.js';
import { blocksOver, renderLines, row, start as startText, where } from './text.js';

export { where };

export const shows = (name) => ['.md', '.markdown'].includes(extension(name));
export const hint = () => 'Click a paragraph, heading or list item to comment on it, or a line number in the source.';

// An address on the web and a place in the page itself are followed as
// they are. A path is the name of another file, which only the application
// knows where to read. An address of any other scheme is one for a program
// of the human's machine to open, and is not followed.
function resolved(links, destination, type) {
  if (/^(https?:|mailto:|data:|\/\/|#)/i.test(destination)) return destination;
  if (/^[a-z][a-z0-9+.-]*:/i.test(destination)) return undefined;
  return links.resolveLink(destination, type);
}

function converter(links, attachments) {
  // Raw HTML is parsed, so that a block of it is one block as in any
  // Markdown, and then left out: the two rules below are the only ones
  // that would write it.
  const md = markdownit({ html: true, linkify: true });
  md.renderer.rules.html_block = () => '<!-- raw HTML omitted -->\n';
  md.renderer.rules.html_inline = () => '<!-- raw HTML omitted -->';
  md.renderer.rules.s_open = () => '<del>';
  md.renderer.rules.s_close = () => '</del>';
  const lines = (token) => {
    let from = token.map[0] + 1;
    let to = lastLine(md.sourceLines, token.map);
    // A fenced block is its code: the fences are not lines of it.
    if (token.type === 'fence' && to > from) {
      const closed = md.sourceLines[to - 1].trim().startsWith(token.markup);
      if (to - (closed ? 1 : 0) > from) {
        from += 1;
        if (closed) to -= 1;
      }
    }
    return `${from}-${to}`;
  };
  md.core.ruler.push('annone_lines', (state) => {
    md.sourceLines = state.src.split('\n');
    state.tokens.forEach((token, i) => {
      if (token.type !== 'list_item_open') return;
      if (token.map) token.attrSet('data-lines', lines(token));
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
  md.renderer.rules.annone_task = (tokens, idx) => `<input ${tokens[idx].meta.checked ? 'checked="" ' : ''}disabled="" type="checkbox"> `;
  const image = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const src = token.attrGet('src') || '';
    const name = attachmentName(src);
    const to = name && attachments ? attachments(name) : resolved(links, src, 'image');
    token.attrSet('src', to === undefined ? '' : to);
    return image(tokens, idx, options, env, self);
  };
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const href = token.attrGet('href') || '';
    const to = resolved(links, href, 'link');
    if (to === undefined) token.attrs = token.attrs.filter(([name]) => name !== 'href');
    else token.attrSet('href', to);
    // A link opens beside the page, which keeps the place read and a
    // comment being written.
    if (!href.startsWith('#')) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener');
    }
    return self.renderToken(tokens, idx, options);
  };
  return { md, lines };
}

// The last source line of a block, counted from 1: the parser's end is the
// line after the block, and may take the empty lines that follow it.
function lastLine(source, [from, to]) {
  while (to > from + 1 && source[to - 1].trim() === '') to--;
  return to;
}

function attachmentName(destination) {
  return destination.startsWith('attachment:') ? destination.slice('attachment:'.length) : '';
}

export function renderMarkdown(source, links, attachments) {
  const { md, lines } = converter(links, attachments);
  const env = {};
  const tokens = md.parse(source, env);
  let out = '';
  for (let i = 0; i < tokens.length;) {
    let end = i + 1;
    if (tokens[i].nesting === 1) {
      for (let depth = 1; depth > 0; end++) depth += tokens[end].nesting;
    }
    const body = md.renderer.render(tokens.slice(i, end), md.options, env);
    out += tokens[i].map ? `<div class="block" data-lines="${lines(tokens[i])}">${body}</div>\n` : body;
    i = end;
  }
  return out;
}

export async function page({ text, links }) {
  const source = await text();
  return `<div class="page md">${renderMarkdown(source, links)}</div><div class="source" hidden>${renderLines(source)}</div>`;
}

export function start(view) {
  const { content } = view;
  const page = content.querySelector('.page');
  const source = content.querySelector('.source');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'as-source';
  const name = () => {
    button.textContent = source.hidden ? 'Source' : 'Page';
    button.title = source.hidden ? 'Show the Markdown source' : 'Show the file as a page';
  };
  const lineRead = () => {
    const top = content.getBoundingClientRect().top;
    const shown = source.hidden ? page.querySelectorAll('[data-lines]') : source.querySelectorAll('td.n');
    for (const el of shown) {
      if (el.getBoundingClientRect().bottom > top + 1 && !el.querySelector('[data-lines]')) return parseInt(el.dataset.lines || el.dataset.line, 10);
    }
    return null;
  };
  button.addEventListener('click', () => {
    // An empty line has no block of its own; the next block is its place.
    const line = content.scrollTop > 0 ? lineRead() : null;
    source.hidden = !source.hidden;
    page.hidden = !source.hidden;
    content.classList.toggle('as-source', !source.hidden);
    name();
    const target = line === null ? null : source.hidden ? blocksOver(page, [line, Infinity])[0] : row(source, line);
    if (target) content.scrollBy(0, target.getBoundingClientRect().top - content.getBoundingClientRect().top);
    else content.scrollTo(0, 0);
  });
  name();
  view.tools.append(button);
  return startText(view);
}
