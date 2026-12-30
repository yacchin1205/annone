import { escapeHTML } from '../html.js';
import { renderMarkdown } from './markdown.js';
import { lines, renderLines } from './text.js';

export const commentOn = 'a cell of a Jupyter notebook, lines of its source or one of its outputs';
export const hint = 'Click the label of a cell or an output to comment on it, or a line number of code or a paragraph of Markdown for a part of a cell.';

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

function renderOutput(o, resolve) {
  switch (o.output_type) {
    case 'stream':
      return `<pre class="stream ${escapeHTML(o.name || '')}">${escapeHTML(terminalText(multiline(o.text)))}</pre>`;
    case 'error': {
      const text = o.traceback && o.traceback.length ? o.traceback.join('\n') : `${o.ename}: ${o.evalue}`;
      return `<pre class="error">${escapeHTML(terminalText(text))}</pre>`;
    }
    case 'display_data':
    case 'execute_result':
    case 'update_display_data': {
      const data = o.data || {};
      const mediaType = SHOWN.find((t) => t in data) || '';
      const text = multiline(data[mediaType]);
      if (mediaType === 'text/html') {
        const doc = `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">${text}`;
        return `<iframe class="html" sandbox="allow-same-origin" srcdoc="${escapeHTML(doc)}"></iframe>`;
      }
      if (PICTURED.has(mediaType)) return `<img src="${escapeHTML(dataURL(mediaType, text))}" alt="">`;
      if (mediaType === 'text/markdown') return `<div class="md">${renderMarkdown(text, resolve)}</div>`;
      if (mediaType === 'text/plain') return `<pre>${escapeHTML(terminalText(text))}</pre>`;
      return `<p class="other">This output (${escapeHTML(Object.keys(data).join(', '))}) is not shown here.</p>`;
    }
    default:
      return `<p class="other">This output (${escapeHTML(o.output_type)}) is not shown here.</p>`;
  }
}

function renderNotebook(nb, resolve) {
  let out = '';
  (nb.cells || []).forEach((c, i) => {
    const n = i + 1;
    let label = `[${n}] ${c.cell_type}`;
    if (c.cell_type === 'code' && c.execution_count !== null && c.execution_count !== undefined) label += ` · In [${c.execution_count}]`;
    out += `<section class="cell ${escapeHTML(c.cell_type)}" data-cell="${n}" data-cell-id="${escapeHTML(c.id || '')}"><div class="label">${escapeHTML(label)}</div>`;
    const source = multiline(c.source);
    if (c.cell_type === 'markdown') {
      const attached = c.attachments || {};
      const attachments = (name) => {
        const types = attached[name] || {};
        const mediaType = Object.keys(types).find((t) => PICTURED.has(t));
        return mediaType ? dataURL(mediaType, multiline(types[mediaType])) : '';
      };
      out += `<div class="md">${renderMarkdown(source, resolve, attachments)}</div>`;
    } else if (source !== '') {
      out += renderLines(source, '');
    }
    (c.outputs || []).forEach((o, j) => {
      const m = j + 1;
      let body;
      try {
        body = renderOutput(o, resolve);
      } catch (err) {
        throw new Error(`cell ${n} output ${m}: ${err.message}`);
      }
      out += `<div class="output" data-output="${m}"><div class="label">output ${m}</div>${body}</div>`;
    });
    out += '</section>\n';
  });
  return out;
}

export async function page({ text, resolve }) {
  return renderNotebook(readNotebook(await text()), resolve);
}

function cellAnchor(section) {
  const anchor = { cell: Number(section.dataset.cell) };
  if (section.dataset.cellId) anchor.cell_id = section.dataset.cellId;
  return anchor;
}

export function start(view) {
  const { content } = view;
  const cellOf = (anchor) => content.querySelector(`section.cell[data-cell="${anchor.cell}"]`);
  const text = lines(view, { scopeAt: (el) => el.closest('section.cell'), within: cellAnchor });

  content.addEventListener('click', (event) => {
    const label = event.target.closest('.label');
    if (!label) return;
    const output = label.closest('.output');
    const anchor = cellAnchor(label.closest('section.cell'));
    if (output) anchor.output = Number(output.dataset.output);
    view.point(anchor, () => label.classList.add('sel'));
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

  const outputOf = (cell, anchor) => cell.querySelector(`.output[data-output="${anchor.output}"]`);
  return {
    mark(anchor) {
      const cell = cellOf(anchor);
      if (!cell) return;
      if (anchor.output !== undefined) {
        const output = outputOf(cell, anchor);
        if (output) output.querySelector(':scope > .label').classList.add('has');
      } else if (anchor.lines) {
        text.mark(cell, anchor.lines);
      } else {
        cell.querySelector(':scope > .label').classList.add('has');
      }
    },
    reveal(anchor) {
      const cell = cellOf(anchor);
      if (!cell) return null;
      if (anchor.output !== undefined) return outputOf(cell, anchor);
      if (anchor.lines) return text.reveal(cell, anchor.lines);
      return cell;
    },
  };
}
