// Both wordings of a kind of place are side by side, so that one is not
// changed without the other.

const percent = (v) => Math.round(v * 100) + '%';

function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds - minutes * 60).toFixed(1).padStart(4, '0')}`;
}

function parts(anchor) {
  if (anchor.cell !== undefined) {
    const { cell, cell_id: id, ...within } = anchor;
    const part = [`cell ${cell}`, id ? `cell ${cell} (id ${id})` : `cell ${cell}`];
    if (within.output !== undefined) return [part, [`output ${within.output}`, `output ${within.output}`]];
    return within.lines ? [part, ...parts(within)] : [part];
  }
  if (anchor.page !== undefined) {
    const { page, ...on } = anchor;
    return [[`page ${page}`, `page ${page}`], ...parts(on)];
  }
  if (anchor.lines) {
    const [first, last] = anchor.lines;
    return [first === last ? [`line ${first}`, `L${first}`] : [`lines ${first}–${last}`, `L${first}-${last}`]];
  }
  if (anchor.point) {
    const at = `(${percent(anchor.point[0])}, ${percent(anchor.point[1])})`;
    return [['at ' + at, at]];
  }
  if (anchor.rect) {
    const [x, y, w, h] = anchor.rect.map(percent);
    return [[`area at (${x}, ${y}) ${w} × ${h}` + (anchor.quote ? `: “${anchor.quote}”` : ''), `area (${x}, ${y}) ${w}x${h}`]];
  }
  if (anchor.time !== undefined) return [['at ' + clock(anchor.time), 'at ' + clock(anchor.time)]];
  return [['the whole file', 'whole file']];
}

export function shown(anchor) {
  return parts(anchor).map(([seen]) => seen).join(', ');
}

export function said(anchor) {
  return parts(anchor).map(([, told]) => told).join(' ');
}
