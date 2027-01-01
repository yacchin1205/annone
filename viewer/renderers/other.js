import { element } from '../element.js';
import { sheetToCanvas } from '../picture.js';

export const hint = () => 'Comment on the file as a whole.';

export const describeAnchor = () => 'In a file that is not shown there is none: the comment is on the file as a whole.';

export const mediaType = () => 'application/octet-stream';

export const where = () => 'the whole file';

export const shows = () => false;

export function render(view) {
  view.content.append(element('p', { class: 'other' }, 'This file is not shown here. Comment on it as a whole.'));
  view.rest({});
  return {
    mark: () => () => {},
    reveal: () => null,
    toCanvas: () => sheetToCanvas(view.content, []),
  };
}
