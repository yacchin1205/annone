import { escapeHTML } from '../html.js';

export const commentOn = 'lines of a text';
export const hint = 'Click a line number to comment on it; shift-click to extend the range.';

// Rows have no id where idPrefix is empty: a page that holds several texts
// would repeat them.
export function renderLines(source, idPrefix) {
  const lines = (source.endsWith('\n') ? source.slice(0, -1) : source).split('\n');
  const rows = lines.map((line, i) => {
    const id = idPrefix ? ` id="${idPrefix}${i + 1}"` : '';
    return `<tr${id}><td class="n" data-line="${i + 1}">${i + 1}</td><td class="c">${escapeHTML(line)}</td></tr>\n`;
  });
  return `<table class="text">${rows.join('')}</table>`;
}

export async function page({ text }) {
  return renderLines(await text(), 'L');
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
    return from <= lines[1] && to >= lines[0] && !block.closest('.output');
  };
  return Array.from(scope.querySelectorAll('[data-lines]')).filter((block) =>
    over(block) && !Array.from(block.querySelectorAll('[data-lines]')).some(over));
}

export function lines(view, { scopeAt, within }) {
  const { content, host, say } = view;

  // A drag that selects text ends in a click; it is a selection to copy,
  // not a block to comment on, and opening the composer would drop it.
  const selecting = () => {
    const s = window.getSelection();
    return s !== null && !s.isCollapsed && content.contains(s.anchorNode);
  };

  // A text on the page is a table, a row per line, and the browser's own
  // copy of one leaves the empty lines out: so what is selected is copied
  // as its lines, cut where the selection is.
  document.addEventListener('copy', (event) => {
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

  // A button that copies writes to the clipboard, which a frame may do
  // only where its host lets it: so the buttons are there where the host
  // says it does.
  if (host.copy === true) {
    const copy = (text, button) => {
      navigator.clipboard.writeText(text).then(() => {
        const label = button.textContent;
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = label; }, 1200);
      }, (err) => say('Copying failed: ' + err.message));
    };
    const whole = document.createElement('button');
    whole.id = 'copy';
    whole.textContent = 'Copy file';
    whole.title = 'Copy the whole file as it is';
    whole.addEventListener('click', () => {
      host.text().then((text) => copy(text, whole), (err) => say('Copying failed: ' + err.message));
    });
    document.querySelector('header').appendChild(whole);
    for (const pre of content.querySelectorAll(':is(.markdown, .md) pre')) {
      const button = document.createElement('button');
      button.className = 'copy-block';
      button.textContent = 'Copy';
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        copy(pre.querySelector('code') ? pre.querySelector('code').textContent : pre.textContent, button);
      });
      pre.appendChild(button);
    }
  }

  const select = (scope, from, to) => {
    const first = row(scope, from);
    const anchor = { ...within(scope), lines: [from, to], quote: first.querySelector('.c').textContent.trim().slice(0, 200) };
    view.point(anchor, () => {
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
    if (event.target.closest('a') || event.target.closest('.output') || event.target.closest('button') || selecting()) return;
    const block = event.target.closest('[data-lines]');
    if (!block) return;
    const [from, to] = block.dataset.lines.split('-').map(Number);
    const anchor = { ...within(scopeAt(block)), lines: [from, to], quote: block.textContent.trim().replace(/\s+/g, ' ').slice(0, 200) };
    view.point(anchor, () => block.classList.add('sel'));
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

export function oneText(view) {
  const text = lines(view, { scopeAt: () => view.content, within: () => ({}) });
  return {
    mark(anchor) {
      if (anchor.lines) text.mark(view.content, anchor.lines);
    },
    reveal: (anchor) => (anchor.lines ? text.reveal(view.content, anchor.lines) : null),
  };
}

export const start = oneText;
