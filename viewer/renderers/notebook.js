import { element } from '../element.js';
import { extension } from '../extension.js';
import { sheetToCanvas } from '../picture.js';
import { markdown } from './markdown.js';
import { copyFile, lined, MARKS, where as whereLines } from './text.js';

export const shows = (name) => extension(name) === '.ipynb';
export const hint = () => 'Click a line number of code or of what a cell printed, or a paragraph of Markdown, to comment on it; a figure or a table by its label.';

export const describeAnchor = () => 'In a Jupyter notebook it is `cell`, counted from 1, and `part`: `source` with `lines` of the source of the cell, or `output` with `output`, counted from 1 in the cell, and `lines` of that output where it is text.';

export const mediaType = () => 'text/plain; charset=utf-8';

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

export function terminalText(text) {
  const lines = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split('\n').map((line) => {
    const written = line.replace(/\r+$/, '');
    return written.slice(written.lastIndexOf('\r') + 1);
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

const nothing = () => {};

// What a cell printed is shown by its lines, as a text is, and takes a
// comment on them; a figure or a table has none, and is pointed at whole,
// by its label.
function output(view, o, anchored, frames) {
  const text = (source, className) => {
    const shown = lined(view, terminalText(source), anchored);
    return { ...shown, element: className ? element('div', { class: className }, shown.element) : shown.element };
  };
  const whole = (made) => ({ element: made });
  const unshown = (what) => whole(element('p', { class: 'other' }, `This output (${what}) is not shown here.`));
  switch (o.output_type) {
    case 'stream':
      return text(multiline(o.text), `stream ${o.name || ''}`);
    case 'error':
      return text(o.traceback && o.traceback.length ? o.traceback.join('\n') : `${o.ename}: ${o.evalue}`, 'error');
    case 'display_data':
    case 'execute_result':
    case 'update_display_data': {
      const data = o.data || {};
      const mediaType = SHOWN.find((t) => t in data) || '';
      const source = multiline(data[mediaType]);
      if (mediaType === 'text/html') {
        const frame = element('iframe', { class: 'html', sandbox: 'allow-same-origin' });
        frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">${source}`;
        frames.push(frame);
        return whole(frame);
      }
      if (PICTURED.has(mediaType)) return whole(element('img', { src: dataURL(mediaType, source), alt: '' }));
      if (mediaType === 'text/markdown') return markdown(view, source, anchored);
      if (mediaType === 'text/plain') return text(source);
      return unshown(Object.keys(data).join(', '));
    }
    default:
      return unshown(o.output_type);
  }
}

function cell(view, c, n, frames) {
  let label = `[${n}] ${c.cell_type}`;
  if (c.cell_type === 'code' && c.execution_count !== null && c.execution_count !== undefined) label += ` · In [${c.execution_count}]`;
  const written = multiline(c.source);
  const inSource = (lines) => ({ cell: n, part: 'source', lines });
  let source = null;
  if (c.cell_type === 'markdown') {
    const attached = c.attachments || {};
    source = markdown(view, written, inSource, (name) => {
      const types = attached[name] || {};
      const mediaType = Object.keys(types).find((t) => PICTURED.has(t));
      return mediaType ? dataURL(mediaType, multiline(types[mediaType])) : '';
    });
  } else if (written !== '') {
    source = lined(view, written, inSource);
  }
  const section = element('section', { class: `cell ${c.cell_type}` }, element('div', { class: 'label' }, label), element('div', { class: 'source' }, ...(source ? [source.element] : [])));
  const outputs = (c.outputs || []).map((o, j) => {
    const m = j + 1;
    const here = { cell: n, part: 'output', output: m };
    let shown;
    try {
      shown = output(view, o, (lines) => ({ ...here, lines }), frames);
    } catch (err) {
      throw new Error(`cell ${n} output ${m}: ${err.message}`);
    }
    const name = shown.mark ? element('div', { class: 'label' }, `output ${m}`) : element('button', { type: 'button', class: 'label' }, `output ${m}`);
    if (!shown.mark) {
      name.addEventListener('click', () => view.point(here, () => {
        name.classList.add('sel');
        return () => name.classList.remove('sel');
      }));
    }
    const holder = element('div', { class: 'output' }, name, shown.element);
    section.append(holder);
    return { ...shown, element: holder, label: name };
  });
  return { element: section, source, outputs };
}

export async function render(view) {
  const nb = readNotebook(await view.text());
  const frames = [];
  const cells = (nb.cells || []).map((c, i) => cell(view, c, i + 1, frames));
  // The frame has the page's origin but runs nothing, so the viewer reads
  // how tall its document is.
  for (const frame of frames) {
    const fit = () => { frame.style.height = frame.contentDocument.documentElement.scrollHeight + 'px'; };
    frame.addEventListener('load', () => {
      fit();
      for (const image of frame.contentDocument.images) image.addEventListener('load', fit);
    });
  }
  view.tools.append(copyFile(view));
  view.content.append(...cells.map((made) => made.element));

  // A notebook the agent has changed may no longer have the cell or the
  // output a comment was on, and its lines are of what is there now.
  const partOf = (anchor) => {
    const at = cells[anchor.cell - 1];
    if (!at) return null;
    return (anchor.part === 'source' ? at.source : at.outputs[anchor.output - 1]) ?? null;
  };
  return {
    mark(anchor) {
      const part = partOf(anchor);
      if (!part) return nothing;
      if (anchor.lines === undefined) {
        part.label.classList.add('has');
        return () => part.label.classList.remove('has');
      }
      return part.mark ? part.mark(anchor.lines) : nothing;
    },
    reveal(anchor) {
      const part = partOf(anchor);
      if (!part) return null;
      if (anchor.lines === undefined) return part.element;
      return part.reveal ? part.reveal(anchor.lines) : null;
    },
    toCanvas: () => sheetToCanvas(view.content, MARKS),
  };
}
