import { element } from '../element.js';
import { sheet } from '../picture.js';

export const hint = () => 'Comment on the file as a whole.';

export const anchor = () => 'In a file that is not shown there is none: the comment is on the file as a whole.';

export const type = () => 'application/octet-stream';

export const where = () => 'the whole file';

export const shows = () => false;

export function render(view) {
  view.content.append(element('p', { class: 'other' }, 'This file is not shown here. Comment on it as a whole.'));
  view.rest({});
  return {
    mark: () => () => {},
    reveal: () => null,
    toWriteOn: () => sheet(view.content, []),
  };
}
