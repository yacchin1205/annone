import { extension } from '../extension.js';
import { escapeHTML } from '../html.js';
import { renderMarkdown } from './markdown.js';
import { lines, renderLines, where as whereLines } from './text.js';

export const shows = (name) => extension(name) === '.ipynb';
export const hint = () => 'Click a line number of code or of what a cell printed, or a paragraph of Markdown, to comment on it; a figure or a table by its label.';

export function where(anchor) {
  if (anchor.part === 'source') return `cell ${anchor.cell}, ${whereLines(anchor)}`;
  return `cell ${anchor.cell}, output ${anchor.output}` + (anchor.lines === undefined ? '' : `, ${whereLines(anchor)}`);
}

function multiline(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join('');
  return '';
}

function readNotebook(text) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch (err) {
    throw new Error('not a notebook: ' + err.message);
  }
  if (nb.nbformat !== 4) throw new Error(`nbformat ${nb.nbformat} is not read; only 4 is`);
  return nb;
}

// The richest first: an output is shown as the first of these it has.
const SHOWN = ['text/html', 'image/svg+xml', 'image/png', 'image/jpeg', 'image/gif', 'text/markdown', 'text/plain'];
const PICTURED = new Set(['image/svg+xml', 'image/png', 'image/jpeg', 'image/gif']);

function terminalText(text) {
  const lines = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split('\n').map((line) => {
    const at = line.replace(/\r+$/, '').lastIndexOf('\r');
    return at >= 0 ? line.slice(at + 1) : line;
  });
  const joined = lines.join('\n');
  return joined.endsWith('\n') ? joined.slice(0, -1) : joined;
}

function dataURL(mediaType, text) {
  if (mediaType === 'image/svg+xml') return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  return `data:${mediaType};base64,${text.replace(/\s+/g, '')}`;
}

// An HTML output, a data frame's table most often, is shown in a frame
// that runs no script and loads nothing from elsewhere.
const FRAME_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

// An output that is text is shown by its lines, as a text is, and takes a
// comment on them; a figure or a table has none, and is pointed at whole.
const lined = (html) => ({ html, lined: true });
const whole = (html) => ({ html, lined: false });

function renderOutput(o, links) {
  switch (o.output_type) {
    case 'stream':
      return lined(`<div class="stream ${escapeHTML(o.name || '')}">${renderLines(terminalText(multiline(o.text)))}</div>`);
    case 'error': {
      const text = o.traceback && o.traceback.length ? o.traceback.join('\n') : `${o.ename}: ${o.evalue}`;
      return lined(`<div class="error">${renderLines(terminalText(text))}</div>`);
    }
    case 'display_data':
    case 'execute_result':
    case 'update_display_data': {
      const data = o.data || {};
      const mediaType = SHOWN.find((t) => t in data) || '';
      const text = multiline(data[mediaType]);
      if (mediaType === 'text/html') {
        const doc = `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">${text}`;
        return whole(`<iframe class="html" sandbox="allow-same-origin" srcdoc="${escapeHTML(doc)}"></iframe>`);
      }
      if (PICTURED.has(mediaType)) return whole(`<img src="${escapeHTML(dataURL(mediaType, text))}" alt="">`);
      if (mediaType === 'text/markdown') return lined(`<div class="md">${renderMarkdown(text, links)}</div>`);
      if (mediaType === 'text/plain') return lined(renderLines(terminalText(text)));
      return whole(`<p class="other">This output (${escapeHTML(Object.keys(data).join(', '))}) is not shown here.</p>`);
    }
    default:
      return whole(`<p class="other">This output (${escapeHTML(o.output_type)}) is not shown here.</p>`);
  }
}

function renderNotebook(nb, links) {
  let out = '';
  (nb.cells || []).forEach((c, i) => {
    const n = i + 1;
    let label = `[${n}] ${c.cell_type}`;
    if (c.cell_type === 'code' && c.execution_count !== null && c.execution_count !== undefined) label += ` · In [${c.execution_count}]`;
    out += `<section class="cell ${escapeHTML(c.cell_type)}" data-cell="${n}"><div class="label">${escapeHTML(label)}</div><div class="source">`;
    const source = multiline(c.source);
    if (c.cell_type === 'markdown') {
      const attached = c.attachments || {};
      const attachments = (name) => {
        const types = attached[name] || {};
        const mediaType = Object.keys(types).find((t) => PICTURED.has(t));
        return mediaType ? dataURL(mediaType, multiline(types[mediaType])) : '';
      };
      out += `<div class="md">${renderMarkdown(source, links, attachments)}</div>`;
    } else if (source !== '') {
      out += renderLines(source);
    }
    out += '</div>';
    (c.outputs || []).forEach((o, j) => {
      const m = j + 1;
      let shown;
      try {
        shown = renderOutput(o, links);
      } catch (err) {
        throw new Error(`cell ${n} output ${m}: ${err.message}`);
      }
      const label = shown.lined ? `<div class="label">output ${m}</div>` : `<button type="button" class="label">output ${m}</button>`;
      out += `<div class="output" data-output="${m}">${label}${shown.html}</div>`;
    });
    out += '</section>\n';
  });
  return out;
}

export async function page({ text, links }) {
  return renderNotebook(readNotebook(await text()), links);
}

export function start(view) {
  const { content } = view;
  const cellOf = (el) => Number(el.closest('section.cell').dataset.cell);
  // What holds lines: the source of a cell, or one of its outputs.
  const anchored = (scope, lines) => (scope.matches('.output')
    ? { cell: cellOf(scope), part: 'output', output: Number(scope.dataset.output), lines }
    : { cell: cellOf(scope), part: 'source', lines });
  const text = lines(view, { scopeAt: (el) => el.closest('.output, .source'), anchored });

  content.addEventListener('click', (event) => {
    const label = event.target.closest('button.label');
    if (!label) return;
    const output = label.closest('.output');
    view.point({ cell: cellOf(output), part: 'output', output: Number(output.dataset.output) }, () => label.classList.add('sel'));
  });

  // The frame has the page's origin but runs nothing, so the viewer reads
  // how tall its document is.
  const fit = (frame) => {
    const doc = frame.contentDocument;
    if (doc && doc.documentElement) frame.style.height = doc.documentElement.scrollHeight + 'px';
  };
  for (const frame of content.querySelectorAll('iframe.html')) {
    const loaded = () => {
      fit(frame);
      for (const image of frame.contentDocument.images) image.addEventListener('load', () => fit(frame));
    };
    frame.addEventListener('load', loaded);
    // Its document is in the page already and may have loaded before this
    // ran.
    if (frame.contentDocument && frame.contentDocument.readyState === 'complete') loaded();
  }

  // A notebook the agent has changed may no longer have the cell or the
  // output a comment was on.
  const scopeOf = (anchor) => {
    const cell = content.querySelector(`section.cell[data-cell="${anchor.cell}"]`);
    if (!cell) return null;
    return anchor.part === 'source' ? cell.querySelector(':scope > .source') : cell.querySelector(`:scope > .output[data-output="${anchor.output}"]`);
  };
  return {
    mark(anchor) {
      const scope = scopeOf(anchor);
      if (!scope) return;
      if (anchor.lines === undefined) scope.querySelector(':scope > .label').classList.add('has');
      else text.mark(scope, anchor.lines);
    },
    reveal(anchor) {
      const scope = scopeOf(anchor);
      if (!scope) return null;
      return anchor.lines === undefined ? scope : text.reveal(scope, anchor.lines);
    },
  };
}
