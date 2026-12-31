import { element } from '../element.js';
import { extension } from '../extension.js';
import { wholeOf } from '../part.js';

export const shows = (name) => extension(name) === '.stl';

export const hint = () => 'Drag to turn the model. Comment on the file as a whole, or write on what is shown by hand.';

export const anchor = () => 'In a 3D model in an STL file there is none: the comment is on the model as a whole. A place on it is shown in a picture written on by hand, which is of the model from any side with its X, Y and Z axes drawn, or of its top, front and right side, each named with the way its axes run.';

export const type = () => 'model/stl';

export const where = () => 'the whole file';

// What draws a model is as large as the rest of the Viewer, so it is not
// loaded until here. Unlike PDF.js it is the Viewer's own and is where the
// Viewer is, so no application names its place.
export async function render(view) {
  const [{ draw }, response] = await Promise.all([import('../model/drawing.js'), fetch(view.file.url)]);
  if (!response.ok) throw new Error(`the file could not be read: ${response.status}`);
  const drawn = draw(await response.arrayBuffer());
  view.content.append(drawn.element);
  view.cleanup(drawn.stop);

  const views = [['free', 'Any side', 'Turn the model to see it from any side'], ['three', 'Three views', 'See the model from the top, the front and the right']];
  const buttons = views.map(([which, label, title]) => {
    const button = element('button', { type: 'button', title, 'aria-pressed': 'false' }, label);
    button.addEventListener('click', () => show(which));
    return button;
  });
  function show(which) {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(views[i][0] === which)));
    drawn.show(which);
  }
  view.tools.append(...buttons);
  show('free');

  view.rest({});
  return {
    // A place on a model is pointed at by writing on it by hand.
    mark: () => () => {},
    reveal: () => null,
    toWriteOn: () => wholeOf(drawn.element),
  };
}
