# annone

annone lets a person review a file by pointing at places in it, for an AI agent to read. The reviewer comments on lines of a text, a region of an image or a PDF page, a moment of a video, a cell of a notebook, or writes on the file by hand on a tablet.

The name is *ano ne* (あのね), what you say in Japanese before you tell someone something, "hey, about this…", and it begins like *annotate*: a reviewer points at a place in a file and says what is on their mind.

It has two parts:

- **[annone Viewer](viewer/README.md)**: a browser library that shows the file and takes the comments. An application embeds it and keeps the comments itself. Published on npm as [`annone`](https://www.npmjs.com/package/annone).
- **[annone Server](server/README.md)**: a service that shows a file to the person in a chat such as ChatGPT, and passes handwriting between the viewer and a tablet. It runs at [annone.opeco.link](https://annone.opeco.link/).

What each part is responsible for is described in [`docs/model/architecture.svg`](docs/model/architecture.svg).

## License

MIT
