import * as image from './image.js';
import * as markdown from './markdown.js';
import * as media from './media.js';
import * as notebook from './notebook.js';
import * as other from './other.js';
import * as pdf from './pdf.js';
import * as text from './text.js';

export const renderers = { image, markdown, media, notebook, other, pdf, text };

// What a comment can be on, for an agent to be told: said by each
// renderer, so that a kind of file is not left out of the telling. A file
// of no kind that is shown is not among them: an agent is not to hand one
// over.
export const places = [text, markdown, image, pdf, media, notebook].map((renderer) => renderer.commentOn);
