import * as image from './image.js';
import * as markdown from './markdown.js';
import * as media from './media.js';
import * as model from './model.js';
import * as notebook from './notebook.js';
import * as other from './other.js';
import * as pdf from './pdf.js';
import * as text from './text.js';

// A kind of file is the name of the renderer that shows it. No two show
// the same file, so the order they are written in decides nothing.
export const renderers = { image, markdown, media, model, notebook, other, pdf, text };
