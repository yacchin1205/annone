import { element } from '../element.js';
import { sheetOf } from '../part.js';

export const hint = () => 'Comment on the file as a whole.';

export const where = () => 'the whole file';

export const shows = () => false;

export function render(view) {
  view.content.append(element('p', { class: 'other' }, 'This file is not shown here. Comment on it as a whole.'));
  view.rest({});
  return {
    mark: () => () => {},
    reveal: () => null,
    toWriteOn: () => sheetOf(view.content),
  };
}
