# annone

A file viewer where a person can point at a place in a file and leave a comment on it, for an AI agent to read.

Describing in words where something is wrong in a file is tedious. With annone, the reviewer points at it instead: lines of a text file, a block of a Markdown page, a point or a region of an image or a PDF page, a moment in a video or an audio file, a line of a notebook cell or of its output. The application receives each comment together with its location, as data.

A 3D model in an STL file is shown from any side and in three views, for checking it before it is printed.

The reviewer can also write on the file by hand, on a tablet with a pen for example: see [Writing by hand](#writing-by-hand).

annone is a browser library. It does not store anything: the file, the comments and the handwriting belong to the application, which also decides what the reviewer is allowed to do.

## Installation

```sh
npm install annone
```

## Usage

```js
import { Viewer } from 'annone';
import 'annone/viewer.css';

Viewer.pdfjs = '/pdfjs/';

let comments = [];
const file = { name: 'report.md', kind: Viewer.kindOf('report.md'), hash: 'sha256:…', url: '/files/report.md' };
const viewer = await Viewer.show(
  document.getElementById('viewer'),
  file,
  comments,
  { commenting: true, resolving: true, copying: true, handwriting: false },
  { resolveLink: (path, type) => undefined },
  [],
);

const update = (next) => {
  comments = next;
  viewer.setComments(comments);
};
viewer.on({
  commentAdded: ({ anchor, body }) => update([...comments, { id: crypto.randomUUID(), time: new Date().toISOString(), fileHash: file.hash, anchor, body, resolved: false }]),
  commentRevised: ({ id, body }) => update(comments.map((c) => (c.id === id ? { ...c, body } : c))),
  commentRemoved: ({ id }) => update(comments.filter((c) => c.id !== id)),
  commentResolved: ({ id, resolved }) => update(comments.map((c) => (c.id === id ? { ...c, resolved } : c))),
  unsavedCommentChanged: ({ present }) => {},
});
```

The viewer renders the state it is given and notifies the listener of user actions. It does not change the comments itself: a new comment appears once the application passes the updated list to `setComments`.

### Without a bundler

The package also ships a single ES module with its dependencies bundled:

```html
<link rel="stylesheet" href="/annone/viewer.css">
<script type="module">
  import { Viewer } from '/annone/dist/annone.js';
</script>
```

## API

The complete interface is specified as a UML class diagram in [`docs/model/viewer/interface.svg`](https://github.com/yacchin1205/annone/blob/main/docs/model/viewer/interface.svg).

| | |
|---|---|
| `Viewer.show(place, file, comments, permission, links, handwritings)` | Renders a file into the element `place`. Returns a promise that resolves to a viewer. |
| `Viewer.kindOf(name)` | Returns the kind of a file based on its name: `text`, `markdown`, `image`, `pdf`, `media`, `notebook`, `model`, or `other`. A file of kind `other` is not rendered and can only be commented on as a whole. |
| `Viewer.describeAnchor(kind)` | Returns a sentence that describes the anchor of a comment in a file of the kind, for an application to pass on to whoever reads the comments. |
| `Viewer.mediaTypeOf(kind, name)` | Returns the media type the kind reads the file as, such as `image/png` or `text/plain; charset=utf-8`, or `undefined` when the kind has no type for the name. An application that serves files may use it for `Content-Type`. |
| `Viewer.pdfjs` | The URL where the application serves PDF.js. See [PDF.js](#pdfjs). |
| `Viewer.reviewTool` | The URL of the review tool. See [Writing by hand](#writing-by-hand). |
| `viewer.setComments(comments)` | Replaces the list of comments. |
| `viewer.setHandwritings(handwritings)` | Replaces the list of handwritings. |
| `viewer.setPermission(permission)` | Replaces the permission. |
| `viewer.addTool(element)` | Adds an element of the application to the viewer's toolbar. |
| `viewer.on(listener)` | Registers a listener for user actions. |
| `viewer.destroy()` | Removes the viewer from its element. |

### File

`{ name, kind, hash, url }`

- `kind` is chosen by the application. `Viewer.kindOf(name)` derives it from a file name.
- `url` is where the page fetches the content. Cross-origin URLs are requested with CORS.
- `hash` identifies this version of the content.

### Permission

`{ commenting, resolving, copying, handwriting }`, all booleans: whether the reviewer may add, edit and delete comments, mark a comment as resolved, copy the file, and write on the file by hand.

### Comment

`{ anchor, body, resolved, fileHash, id, time }`

The reviewer provides `anchor`, `body` and `resolved`. The application assigns `id`, `time`, and `fileHash`, the hash of the file the comment was made on. When `fileHash` differs from the hash of the file being shown, the viewer indicates that the file has changed since the comment was made.

### Anchor

The location of a comment. Its shape depends on the kind of the file:

| Kind | Anchor |
|---|---|
| `text`, `markdown` | `{ lines: [first, last] }`, 1-based |
| `image` | `{ point: [x, y] }` or `{ rect: [x, y, width, height] }`, as fractions of the image size, measured from its top-left corner |
| `pdf` | `{ page, point }` or `{ page, rect, quote }`. `page` is 1-based. `quote` is the text inside the region, if any. |
| `media` | `{ time }`, in seconds |
| `notebook` | `{ cell, part: 'source', lines }` or `{ cell, part: 'output', output, lines }`. `cell` and `output` are 1-based. `lines` is present for an output only when the output is text. |
| `model` | `{}`. A place on a model is pointed at by writing on it by hand. |
| `other` | `{}` |

### Listener

An object with one method per user action:

| Method | Argument |
|---|---|
| `commentAdded` | `{ anchor, body }` |
| `commentRevised` | `{ id, body }` |
| `commentRemoved` | `{ id }` |
| `commentResolved` | `{ id, resolved }` |
| `unsavedCommentChanged` | `{ present }`: whether the reviewer has unsaved text |
| `handwritingAdded` | `{ picture }`, a `Blob`: the reviewer sent what they wrote by hand |
| `handwritingRemoved` | `{ id }` |
| `unsavedHandwritingChanged` | `{ present }`: whether a device has a part of the file that it has not sent back |

The viewer calls the method for each action. An application that does not permit handwriting receives none of the last three and need not define them.

### LinkResolver

`resolveLink(path, type)` is called for each link and image in a Markdown file that refers to a path rather than a URL, with `type` being `'link'` or `'image'`. It returns the URL to use, or `undefined` if there is none.

## PDF.js

PDF files are rendered with [PDF.js](https://mozilla.github.io/pdf.js/), which the viewer loads on demand. annone depends on the exact version of `pdfjs-dist` it is built for. The application must serve the files of that package and set their base URL before showing a PDF:

```js
Viewer.pdfjs = '/pdfjs/';
```

The viewer loads `build/pdf.min.mjs` and `build/pdf.worker.min.mjs` from that URL, and the contents of `cmaps/`, `standard_fonts/` and `wasm/`, laid out as in `node_modules/pdfjs-dist`.

## 3D models

An STL file (`.stl`, binary or ASCII) is shown as a 3D model, for checking a part before it is printed:

- **Any side**: the reviewer turns the model by dragging. The X, Y and Z axes are drawn beside it.
- **Three views**: the top, the front and the right side, laid out in third-angle projection and to one scale. Each view is labelled with its name and the directions of its axes, such as `Front: X →, Z ↑`. Z is up.

The reviewer writes on what is shown by hand: see [Writing by hand](#writing-by-hand). The picture the application receives includes the axes and the labels of the views, so that whoever reads it can tell which way the model is seen.

The model is drawn with [three.js](https://threejs.org/). That part of the viewer is about as large as the rest of it, and the viewer loads it only when it shows a model:

- With a bundler, the bundler splits it off. The application does nothing.
- Without a bundler, it is `dist/model.js`, which `dist/annone.js` loads from beside itself. The application serves the two files at the same path.

## Writing by hand

With the `handwriting` permission, the toolbar has a button for writing on the file by hand. The viewer shows a QR code that the reviewer reads with another device, which opens a page of the review tool. Once the reviewer confirms in the viewer that the device is theirs, the device receives a picture of a part of the file, as the viewer shows it. The reviewer writes on the picture and sends it, and the viewer passes it to the application as `handwritingAdded`.

```js
Viewer.reviewTool = 'https://annone.opeco.link/';

let handwritings = [];
const viewer = await Viewer.show(place, file, comments, { commenting: true, resolving: true, copying: true, handwriting: true }, links, handwritings);
const update = (next) => {
  handwritings = next;
  viewer.setHandwritings(handwritings);
};
viewer.on({
  // … the methods for comments
  handwritingAdded: ({ picture }) => update([...handwritings, { id: crypto.randomUUID(), time: new Date().toISOString(), fileHash: file.hash, picture }]),
  handwritingRemoved: ({ id }) => update(handwritings.filter((h) => h.id !== id)),
  unsavedHandwritingChanged: ({ present }) => {},
});
```

The device receives a picture of a part of the file. The picture is of the file alone: the marks of comments and the current selection are not in it. The part depends on the kind of the file, not on the size of the viewer's window:

| Kind | Part |
|---|---|
| `image` | The whole image |
| `pdf` | The whole page that the reviewer is at |
| `media` | The frame that the video is stopped at |
| `text`, `markdown`, `notebook` | From the top of the window, as wide as the file is shown and as high as a sheet of paper of that width |
| `model` | The model as it is turned, or the three views, with the axes and the names of the views |

### Handwriting

`{ picture, fileHash, id, time }`

`picture` is the `Blob` the viewer passed in `handwritingAdded`: an image of the file as the reviewer saw it, with what they wrote on it. The application assigns `id`, `time`, and `fileHash`, as for a comment.

### The review tool

The review tool is a service that passes the pictures between the viewer and the other device. `Viewer.reviewTool` is its URL, ending with `/`. [annone.opeco.link](https://annone.opeco.link/) runs one; its source is in the [annone repository](https://github.com/yacchin1205/annone).

- With the `handwriting` permission and no `Viewer.reviewTool`, `Viewer.show` throws.
- Without the permission, the viewer makes no request to the review tool.
- The pictures are encrypted in the viewer and in the page on the other device. The review tool stores only the encrypted form and has no key to it.
- The picture of the file is made in the page. For it, the viewer reads again the images that the page shows, and nothing else: an image that it cannot read is drawn as a crossed box. A picture larger than 2 MiB is made smaller until it fits.
- The picture is sent only after the reviewer confirms in the viewer that the device that read the code is theirs.
- A page with a Content Security Policy must allow the origin of the review tool in `connect-src`, and `data:` in `img-src`. Under a `style-src` without `'unsafe-inline'`, making the picture of an image file reports one blocked inline style in the console; the picture is not affected.

## How file content is rendered

- Text files are displayed as plain text regardless of their format, including HTML and JavaScript.
- Raw HTML in Markdown is removed.
- HTML outputs in notebooks are rendered in a sandboxed iframe that runs no scripts and loads no external resources.
- A link is active only if it is an `http:`, `https:`, `mailto:` or `data:` URL, a link within the page, or a path resolved by the application. Links with other schemes, such as `javascript:`, are disabled.
- An image that a Markdown file refers to by URL is requested by the browser. Whether it loads is determined by the Content Security Policy of the embedding page.

## License

MIT
