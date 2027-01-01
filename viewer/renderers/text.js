import { element } from '../element.js';
import { extension } from '../extension.js';
import { sheetToCanvas } from '../picture.js';

// The classes a comment and what is selected are marked with, in every
// kind that is shown as lines.
export const MARKS = ['has', 'sel'];

export const hint = () => 'Click a line number to comment on it; shift-click to extend the range.';

export const describeAnchor = () => 'In a text it is `lines: [first, last]`, counted from 1.';

export const mediaType = () => 'text/plain; charset=utf-8';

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

// The lines of a text, without one for its final newline.
export function linesOf(source) {
  return (source.endsWith('\n') ? source.slice(0, -1) : source).split('\n');
}

// A drag that selects text ends in a click; it is a selection to copy,
// not a place to comment on, and opening the composer would drop it.
export function selecting(within) {
  const s = window.getSelection();
  return s !== null && !s.isCollapsed && within.contains(s.anchorNode);
}

// copier gives what copies a text for the human, saying so on the button
// that was pressed.
export function copier(view) {
  return (text, button) => {
    navigator.clipboard.writeText(text).then(() => {
      const label = button.textContent;
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = label; }, 1200);
    }, (err) => view.say('Copying failed: ' + err.message));
  };
}

export function copyFile(view) {
  const copy = copier(view);
  const whole = element('button', { type: 'button', class: 'copy', title: 'Copy the whole file as it is' }, 'Copy file');
  whole.addEventListener('click', () => {
    view.text().then((text) => copy(text, whole), (err) => view.say('Copying failed: ' + err.message));
  });
  return whole;
}

// lined puts a text on the page by its lines and lets the human point at
// them; anchored makes the anchor of a range of its lines. A page may
// hold several, a notebook's cells and what they printed.
export function lined(view, source, anchored) {
  const rows = [];
  const numbers = [];
  const cells = [];
  const lineOf = new WeakMap();
  const body = element('tbody');
  linesOf(source).forEach((line, i) => {
    const button = element('button', { type: 'button', 'aria-label': `Line ${i + 1}` }, String(i + 1));
    const number = element('td', { class: 'n' }, button);
    const cell = element('td', { class: 'c' }, line);
    const row = element('tr', {}, number, cell);
    lineOf.set(number, i + 1);
    lineOf.set(button, i + 1);
    rows.push(row);
    numbers.push(number);
    cells.push(cell);
    body.append(row);
  });
  const table = element('table', { class: 'text' }, body);

  // A row per line, and the browser's own copy of the table leaves the
  // empty lines out: so what is selected is copied as its lines, cut
  // where the selection is.
  table.addEventListener('copy', (event) => {
    const s = window.getSelection();
    if (!s.rangeCount) return;
    const range = s.getRangeAt(0);
    if (!table.contains(range.commonAncestorContainer)) return;
    const copied = [];
    for (const cell of cells) {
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

  const select = (from, to) => {
    view.point(anchored([from, to]), () => {
      const picked = rows.slice(from - 1, to);
      for (const row of picked) row.classList.add('sel');
      return () => { for (const row of picked) row.classList.remove('sel'); };
    });
  };
  let last = null;
  table.addEventListener('click', (event) => {
    const n = lineOf.get(event.target);
    if (n === undefined) return;
    if (event.shiftKey && last !== null) {
      select(Math.min(last, n), Math.max(last, n));
    } else {
      last = n;
      select(n, n);
    }
  });

  // A file changed since a comment was made may no longer have its lines.
  const row = (n) => rows[n - 1] ?? null;
  return {
    element: table,
    row,
    mark([from, to]) {
      const marked = numbers.slice(from - 1, to);
      for (const number of marked) number.classList.add('has');
      return () => { for (const number of marked) number.classList.remove('has'); };
    },
    reveal: ([from]) => row(from),
  };
}

export async function render(view) {
  const text = lined(view, await view.text(), (lines) => ({ lines }));
  view.tools.append(copyFile(view));
  view.content.append(text.element);
  return {
    mark: (anchor) => text.mark(anchor.lines),
    reveal: (anchor) => text.reveal(anchor.lines),
    toCanvas: () => sheetToCanvas(view.content, MARKS),
  };
}
