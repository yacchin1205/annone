import { extension } from '../extension.js';
import { escapeHTML } from '../html.js';

export const hint = () => 'Click a line number to comment on it; shift-click to extend the range.';

// A text is told by its name alone, as every kind is: what a file holds is
// not looked into. A text under another name is shown as one where the
// application says that it is.
const EXTENSIONS = new Set([
  '.txt', '.text', '.log', '.rst', '.adoc', '.org', '.tex', '.bib',
  '.csv', '.tsv', '.json', '.jsonl', '.ndjson', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.xml', '.proto', '.graphql', '.tf',
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx', '.vue', '.svelte',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.kts', '.swift', '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.cs', '.php', '.scala', '.dart',
  '.lua', '.pl', '.r', '.jl', '.ex', '.exs', '.erl', '.hs', '.clj', '.groovy', '.gradle', '.m', '.mm', '.sql',
  '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.mk', '.cmake', '.nix',
  '.diff', '.patch',
]);

export const shows = (name) => EXTENSIONS.has(extension(name));

export const where = ({ lines: [first, last] }) => (first === last ? `line ${first}` : `lines ${first}–${last}`);

export function renderLines(source) {
  const lines = (source.endsWith('\n') ? source.slice(0, -1) : source).split('\n');
  const rows = lines.map((line, i) =>
    `<tr><td class="n" data-line="${i + 1}"><button type="button" aria-label="Line ${i + 1}">${i + 1}</button></td><td class="c">${escapeHTML(line)}</td></tr>\n`);
  return `<table class="text">${rows.join('')}</table>`;
}

export async function page({ text }) {
  return renderLines(await text());
}

export function row(scope, n) {
  const number = scope.querySelector(`td.n[data-line="${n}"]`);
  return number ? number.parentNode : null;
}

// The innermost blocks over the lines, not the list or the quote that
// contains them as well.
export function blocksOver(scope, lines) {
  const over = (block) => {
    const [from, to] = block.dataset.lines.split('-').map(Number);
    return from <= lines[1] && to >= lines[0];
  };
  return Array.from(scope.querySelectorAll('[data-lines]')).filter((block) =>
    over(block) && !Array.from(block.querySelectorAll('[data-lines]')).some(over));
}

// lines makes the texts on a page take comments on their lines. A page may
// hold several texts, a notebook's cells and what they printed: scopeAt
// says which one an element is in, and anchored makes the anchor of lines
// in it.
export function lines(view, { scopeAt, anchored }) {
  const { content, say } = view;

  // A drag that selects text ends in a click; it is a selection to copy,
  // not a block to comment on, and opening the composer would drop it.
  const selecting = () => {
    const s = window.getSelection();
    return s !== null && !s.isCollapsed && content.contains(s.anchorNode);
  };

  // A text on the page is a table, a row per line, and the browser's own
  // copy of one leaves the empty lines out: so what is selected is copied
  // as its lines, cut where the selection is.
  content.addEventListener('copy', (event) => {
    const s = window.getSelection();
    if (!s.rangeCount) return;
    const range = s.getRangeAt(0);
    const at = range.commonAncestorContainer;
    const table = (at.nodeType === Node.ELEMENT_NODE ? at : at.parentNode).closest('table.text');
    if (!table) return;
    const copied = [];
    for (const cell of table.querySelectorAll('td.c')) {
      if (!range.intersectsNode(cell)) continue;
      const part = document.createRange();
      part.selectNodeContents(cell);
      if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
      copied.push(part.toString());
    }
    if (!copied.length) return;
    event.clipboardData.setData('text/plain', copied.join('\n'));
    event.preventDefault();
  });

  const copy = (text, button) => {
    navigator.clipboard.writeText(text).then(() => {
      const label = button.textContent;
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = label; }, 1200);
    }, (err) => say('Copying failed: ' + err.message));
  };
  const whole = document.createElement('button');
  whole.type = 'button';
  whole.className = 'copy';
  whole.textContent = 'Copy file';
  whole.title = 'Copy the whole file as it is';
  whole.addEventListener('click', () => {
    view.text().then((text) => copy(text, whole), (err) => say('Copying failed: ' + err.message));
  });
  view.tools.append(whole);
  for (const pre of content.querySelectorAll('.md pre')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy copy-block';
    button.textContent = 'Copy';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      copy(pre.querySelector('code') ? pre.querySelector('code').textContent : pre.textContent, button);
    });
    pre.append(button);
  }

  const select = (scope, from, to) => {
    view.point(anchored(scope, [from, to]), () => {
      for (let n = from; n <= to; n++) row(scope, n).classList.add('sel');
    });
  };
  let last = null;
  let lastScope = null;
  content.addEventListener('click', (event) => {
    const number = event.target.closest('td.n');
    if (!number) return;
    const scope = scopeAt(number);
    const n = Number(number.dataset.line);
    if (event.shiftKey && last !== null && scope === lastScope) {
      select(scope, Math.min(last, n), Math.max(last, n));
    } else {
      last = n;
      lastScope = scope;
      select(scope, n, n);
    }
  });

  content.addEventListener('click', (event) => {
    if (event.target.closest('a') || event.target.closest('button') || selecting()) return;
    const block = event.target.closest('[data-lines]');
    if (!block) return;
    const [from, to] = block.dataset.lines.split('-').map(Number);
    view.point(anchored(scopeAt(block), [from, to]), () => block.classList.add('sel'));
  });

  return {
    mark(scope, over) {
      for (let n = over[0]; n <= over[1]; n++) {
        const r = row(scope, n);
        if (r) r.querySelector('.n').classList.add('has');
      }
      for (const block of blocksOver(scope, over)) block.classList.add('has');
    },
    // A Markdown page keeps its source hidden: the block is what is seen then.
    reveal(scope, over) {
      const r = row(scope, over[0]);
      return r && !r.closest('[hidden]') ? r : blocksOver(scope, over)[0] || null;
    },
  };
}

export function start(view) {
  const text = lines(view, { scopeAt: () => view.content, anchored: (scope, range) => ({ lines: range }) });
  return {
    mark: (anchor) => text.mark(view.content, anchor.lines),
    reveal: (anchor) => text.reveal(view.content, anchor.lines),
  };
}
