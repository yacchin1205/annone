import { said as where } from './where.js';

export function said(name, comments) {
  const lines = [name];
  for (const comment of comments) {
    let head = `  ${where(comment.anchor)}`;
    if (comment.anchor.quote) head += `  "${comment.anchor.quote}"`;
    lines.push(head);
    for (const line of comment.body.split('\n')) lines.push('    ' + line);
  }
  return lines.join('\n');
}
