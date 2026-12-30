export const hint = () => 'Comment on the file as a whole.';

export const where = () => 'the whole file';

export const shows = () => false;

export function page() {
  return '<p class="other">This file is not shown here. Comment on it as a whole.</p>';
}

export function start(view) {
  view.rest({});
  return {
    mark() {},
    reveal: () => null,
  };
}
