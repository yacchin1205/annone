# annone

A file viewer where a person can point at a place in a file and leave a comment on it, for an AI agent to read.

Describing in words where something is wrong in a file is tedious. With annone, the reviewer points at it instead: lines of a text file, a block of a Markdown page, a point or a region of an image or a PDF page, a moment in a video or an audio file, a line of a notebook cell or of its output. The application receives each comment together with its location, as data.

annone is a browser library. It does not store anything: the file and the comments belong to the application, which also decides what the reviewer is allowed to do.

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
  { commenting: true, resolving: true, copying: true },
  { resolveLink: (path, type) => undefined },
);

const update = (next) => {
  comments = next;
  viewer.setComments(comments);
};
viewer.on({
  addition: ({ anchor, body }) => update([...comments, { id: crypto.randomUUID(), time: new Date().toISOString(), fileHash: file.hash, anchor, body, resolved: false }]),
  revision: ({ id, body }) => update(comments.map((c) => (c.id === id ? { ...c, body } : c))),
  removal: ({ id }) => update(comments.filter((c) => c.id !== id)),
  resolution: ({ id, resolved }) => update(comments.map((c) => (c.id === id ? { ...c, resolved } : c))),
  draft: ({ present }) => {},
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
| `Viewer.show(place, file, comments, permission, links)` | Renders a file into the element `place`. Returns a promise that resolves to a viewer. |
| `Viewer.kindOf(name)` | Returns the kind of a file based on its name: `text`, `markdown`, `image`, `pdf`, `media`, `notebook`, or `other`. A file of kind `other` is not rendered and can only be commented on as a whole. |
| `Viewer.pdfjs` | The URL where the application serves PDF.js. See [PDF.js](#pdfjs). |
| `viewer.setComments(comments)` | Replaces the list of comments. |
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

`{ commenting, resolving, copying }`, all booleans: whether the reviewer may add, edit and delete comments, mark a comment as resolved, and copy the file.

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
| `other` | `{}` |

### Listener

An object with one method per user action:

| Method | Argument |
|---|---|
| `addition` | `{ anchor, body }` |
| `revision` | `{ id, body }` |
| `removal` | `{ id }` |
| `resolution` | `{ id, resolved }` |
| `draft` | `{ present }`: whether the reviewer has unsaved text |

### LinkResolver

`resolveLink(path, type)` is called for each link and image in a Markdown file that refers to a path rather than a URL, with `type` being `'link'` or `'image'`. It returns the URL to use, or `undefined` if there is none.

## PDF.js

PDF files are rendered with [PDF.js](https://mozilla.github.io/pdf.js/), which the viewer loads on demand. annone depends on the exact version of `pdfjs-dist` it is built for. The application must serve the files of that package and set their base URL before showing a PDF:

```js
Viewer.pdfjs = '/pdfjs/';
```

The viewer loads `build/pdf.min.mjs` and `build/pdf.worker.min.mjs` from that URL, and the contents of `cmaps/`, `standard_fonts/` and `wasm/`, laid out as in `node_modules/pdfjs-dist`.

## How file content is rendered

- Text files are displayed as plain text regardless of their format, including HTML and JavaScript.
- Raw HTML in Markdown is removed.
- HTML outputs in notebooks are rendered in a sandboxed iframe that runs no scripts and loads no external resources.
- A link is active only if it is an `http:`, `https:`, `mailto:` or `data:` URL, a link within the page, or a path resolved by the application. Links with other schemes, such as `javascript:`, are disabled.
- An image that a Markdown file refers to by URL is requested by the browser. Whether it loads is determined by the Content Security Policy of the embedding page.

## License

MIT
